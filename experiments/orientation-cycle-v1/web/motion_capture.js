// Kinect joint coordinates are in metres. Map the RGB overlay separately so
// missing preview points never become gesture or clothing measurements.
class KinectJointStabilizer {
    constructor() { this.reset(); }

    reset() {
        this.bodyId = null;
        this.lastTime = null;
        this.spatial = new Map();
        this.screen = new Map();
    }

    // Align the current skeleton as a whole, including the arms. Comparing
    // XZ axes (not screen left/right) preserves a continuous turn in profile.
    sidesReversed(joints, time) {
        let alignment = 0;
        for (const part of ['Shoulder', 'Hip']) {
            const left = joints['left' + part], right = joints['right' + part];
            const a = this.spatial.get('left' + part), b = this.spatial.get('right' + part);
            if (!a || !b || time - Math.min(a.time, b.time) > 150) continue;
            if (!(left?.tracked || left?.inferred) || !(right?.tracked || right?.inferred)) continue;
            const dot = (left.x - right.x) * (a.raw.x - b.raw.x) +
                        (left.z - right.z) * (a.raw.z - b.raw.z);
            if (Number.isFinite(dot)) alignment += dot * (left.tracked && right.tracked ? 1 : 0.35);
        }
        return alignment < 0;
    }

    // Slow down small tremors and unconfirmed jumps. Two consecutive samples
    // moving in the same direction raise the gain, without buffering video.
    smooth(history, name, raw, time, scale, spatial) {
        const prev = history.get(name);
        let point = raw;
        if (prev && time > prev.time && time - prev.time <= 150) {
            const p = prev.point;
            const dx = raw.x - p.x, dy = raw.y - p.y, dz = spatial ? raw.z - p.z : 0;
            const xWeight = spatial ? 1 : (16 / 9) ** 2;
            const distance2 = dx * dx * xWeight + dy * dy + dz * dz;
            const dot = dx * (prev.raw.x - p.x) * xWeight + dy * (prev.raw.y - p.y) +
                (spatial ? dz * (prev.raw.z - p.z) : 0);
            const consistent = Math.max(0, Math.min(dot, distance2));
            const motion = consistent / (consistent + scale * scale);
            const deviation = 1 + distance2 / (9 * scale * scale);
            // A long gap is not evidence for snapping to the next projection.
            const dt = Math.min(time - prev.time, 40) / 1000;
            const rate = spatial ? 8 / deviation + 80 * motion : (8 / deviation + 40 * motion) / Math.sqrt(deviation);
            const gain = 1 - Math.exp(-dt * rate);
            point = { ...raw, x: p.x + dx * gain, y: p.y + dy * gain };
            if (spatial) point.z = p.z + dz * gain;
        }
        history.set(name, { raw, point, time });
        return point;
    }

    update(frame) {
        const time = frame.timestampMs;
        if (this.lastTime !== null && (time <= this.lastTime || time - this.lastTime > 150 ||
            (frame.bodyId != null && this.bodyId !== frame.bodyId))) this.reset();

        const joints = {};
        const previewJoints = {};
        if (frame.bodyId != null && frame.joints) {
            this.bodyId = frame.bodyId;
            this.lastTime = time;
            const swap = this.sidesReversed(frame.joints, time);
            for (const [source, joint] of Object.entries(frame.joints)) {
                const name = !swap ? source : source.replace(/^(left|right)/, side => side === 'left' ? 'right' : 'left');
                const usable = (joint.tracked || joint.inferred) &&
                    Number.isFinite(joint.x) && Number.isFinite(joint.y) && Number.isFinite(joint.z);
                joints[name] = usable ? this.smooth(this.spatial, name, joint, time, 0.04, true) : joint;
                const pixel = frame.colorJoints?.[source];
                if (joint.tracked && Number.isFinite(pixel?.x) && Number.isFinite(pixel?.y)) {
                    // Coordinates here are normalized to the full 16:9 camera image.
                    previewJoints[name] = this.smooth(this.screen, name, pixel, time, 0.015, false);
                }
            }
        }
        for (const [name, sample] of this.screen) {
            if (time - sample.time > 150) this.screen.delete(name);
            else previewJoints[name] ??= sample.point;
        }
        return { ...frame, joints: frame.bodyId == null ? null : joints, previewJoints };
    }
}

class MotionCaptureEngine {
    constructor({ onFrame, onStatus }) {
        this.onFrame = onFrame;
        this.onStatus = onStatus;
        this.isPaused = false;
        this.isPoseTriggerMode = false;
        this.rotationSupported = true;
        this.activePoseKey = 'optimal_1';
        this.isAbsent = true;
        this.stabilizer = new KinectJointStabilizer();
        this.turnTracker = new KinectTurnTracker();
        this.rotationAlgorithm = KinectTurnTracker.VERSION;
        this.resetActivity();
    }

    resetActivity() {
        this.matchStartTime = null;
        this.resetRotation();
        this.stillStartTime = null;
        this.isStill = false;
        this.previous = null;
        this.speed = null;
    }

    resetRotation() {
        this.turnTracker?.reset();
        this.lastTurnState = null;
        this.rotationSamples = {};
        this.rotationRadians = 0;
        this.rotationProgressRadians = 0;
    }

    start() {
        if (this.socket) return;
        const url = new URL('/kinect', location.href);
        url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        const socket = new WebSocket(url);
        socket.binaryType = 'arraybuffer';
        this.socket = socket;
        socket.addEventListener('message', ({ data }) => {
            const bytes = new DataView(data);
            const headerLength = bytes.getUint32(0, true);
            const header = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, headerLength)));
            if (header.state !== 'frame') {
                this.markAbsent();
                this.onStatus(header.state, header.device, header.detail);
                return;
            }
            this.onStatus('connected', header.device);
            const offset = 4 + headerLength;
            this.processFrame(header, data.byteLength > offset ? new Blob([new Uint8Array(data, offset)], { type: 'image/jpeg' }) : null);
        });
        socket.addEventListener('close', () => {
            if (this.socket !== socket) return;
            this.socket = null;
            this.markAbsent();
            this.onStatus('waiting', 'none');
            this.reconnect = setTimeout(() => this.start(), 1000);
        });
        socket.addEventListener('error', () => socket.close());
    }

    stop() {
        clearTimeout(this.reconnect);
        const socket = this.socket;
        this.socket = null;
        socket?.close();
        this.markAbsent();
    }

    pause() { this.isPaused = true; }
    resume() {
        if (this.isPaused) this.resetActivity();
        this.isPaused = false;
    }

    markAbsent() {
        this.stabilizer.reset();
        if (!this.isAbsent) window.onUserStill?.(true);
        this.isAbsent = true;
        this.bodyId = null;
        this.missingSince = null;
        this.resetActivity();
    }

    processFrame(frame, image) {
        this.captureDevice = frame.device;
        this.rotationSupported = frame.rotationSupported !== false;
        // Gesture timing requires a fresh measured wrist, never a held preview point.
        const gestureJoints = frame.joints;
        if (!this.isPaused && frame.bodyId != null && frame.bodyId !== this.bodyId) {
            this.markAbsent();
            this.bodyId = frame.bodyId;
        }
        this.rotationFrame = frame;
        if (frame.device === 'azure' || frame.device === 'v2') {
            frame = this.stabilizer.update(frame);
        }
        if (this.isPaused) {
            if (image) this.onFrame(frame, image);
            return;
        }
        const now = frame.timestampMs;
        if (frame.bodyId == null) {
            if (image) this.onFrame(frame, image);
            this.missingSince ??= now;
            this.matchStartTime = null;
            if (now - this.missingSince >= 5000) this.markAbsent();
            return;
        }
        this.isAbsent = false;
        this.missingSince = null;
        if (image) this.onFrame(frame, image);
        window.onUserDetected?.();
        this.checkActivity(frame.joints, now);
        if (this.isPoseTriggerMode) this.checkGesture(gestureJoints, now);
    }

    checkGesture(joints, now) {
        const changeMaterial = this.activePoseKey === 'spread_arms';
        if (changeMaterial && this.captureDevice !== 'v2') {
            this.matchStartTime = null;
            return;
        }
        const raised = ['left', 'right'].some(side => {
            const shoulder = joints[side + 'Shoulder'];
            const wrist = joints[side + 'Wrist'];
            const hip = joints[side + 'Hip'];
            if (!shoulder?.tracked || !wrist?.tracked || (changeMaterial && !hip?.tracked)) return false;
            const level = changeMaterial ? (shoulder.y + hip.y) / 2 : shoulder.y;
            return wrist.y < level;
        });
        if (!raised) {
            this.matchStartTime = null;
            return;
        }
        this.matchStartTime ??= now;
        const hold = changeMaterial ? 350 : 400;
        const elapsed = now - this.matchStartTime;
        this.onPoseScore?.(Math.min(100, Math.round(elapsed * 100 / hold)));
        if (elapsed < hold) return;
        this.matchStartTime = null;
        this.isPoseTriggerMode = false;
        this.onPoseSuccess?.(this.activePoseKey);
    }

    checkActivity(joints, now) {
        if (this.rotationSupported) this.checkRotation(joints, now);

        const current = { joints, now };
        const previous = this.previous;
        this.previous = current;
        if (!previous || now <= previous.now || now - previous.now > 500) {
            this.stillStartTime = null;
            this.speed = null;
            return;
        }
        let distances = 0;
        let count = 0;
        for (const [name, joint] of Object.entries(joints)) {
            const prior = previous.joints[name];
            if (!joint.tracked || !prior?.tracked) continue;
            distances += Math.hypot(joint.x - prior.x, joint.y - prior.y, joint.z - prior.z);
            count++;
        }
        if (!count) {
            this.stillStartTime = null;
            this.speed = null;
            return;
        }
        const speed = distances / count * 1000 / (now - previous.now);
        this.speed = this.speed === null ? speed : this.speed * 0.9 + speed * 0.1;
        if (this.speed >= 0.07) {
            this.stillStartTime = null;
            this.isStill = false;
        } else {
            this.stillStartTime ??= now;
            if (!this.isStill && now - this.stillStartTime >= 5000) {
                this.isStill = true;
                window.onUserStill?.(false);
            }
        }
    }

    checkRotation(joints, now) {
        if (this.captureDevice === 'v2') return this.checkLegacyV2Rotation(joints, now);
        const result = this.turnTracker.update(this.rotationFrame,
            window.isWebcamSpinEnabled?.() !== false);
        this.lastTurnState = result;
        if (result.advanced) {
            this.stillStartTime = null;
            this.isStill = false;
            window.onWebcamSpinProgress?.();
        }
        if (result.completed) {
            this.isPoseTriggerMode = false;
            console.info('[Rotation confirmed]', JSON.stringify(result.completed));
            window.onUserSpin?.(result.completed);
        }
    }

    checkLegacyV2Rotation(joints, now) {
        if (window.isWebcamSpinEnabled?.() === false) {
            this.resetRotation();
            return;
        }
        // Each line keeps its own angle, so switching shoulder/hip availability
        // cannot add the angle between two different body segments.
        const samples = Object.values(this.rotationSamples);
        if (samples.length && samples.every(sample => now - sample.now > 1000)) {
            this.resetRotation();
        }
        let weightedTurn = 0;
        let weight = 0;
        let hasContinuousSample = false;
        for (const part of ['Shoulder', 'Hip']) {
            const left = joints['left' + part];
            const right = joints['right' + part];
            const usable = joint => joint && (joint.tracked || joint.inferred) &&
                Number.isFinite(joint.x) && Number.isFinite(joint.z);
            if (!usable(left) || !usable(right)) continue;
            const x = left.x - right.x;
            const z = left.z - right.z;
            if (Math.hypot(x, z) < 0.05) continue;
            const angle = Math.atan2(z, x);
            const previous = this.rotationSamples[part];
            this.rotationSamples[part] = { angle, now };
            if (!previous || now <= previous.now || now - previous.now > 1000) continue;
            hasContinuousSample = true;
            // The shoulder/hip line is an axis: a left/right label swap rotates
            // it by PI without physical motion. Unwrap modulo PI, not 2*PI.
            const difference = angle - previous.angle;
            const turn = Math.atan2(Math.sin(2 * difference), Math.cos(2 * difference)) / 2;
            // An abrupt quarter-turn or more between samples is ambiguous
            // (commonly a left/right joint swap), so do not count it as motion.
            if (Math.abs(turn) >= Math.PI / 2) continue;
            const confidence = (left.tracked ? 1 : 0.25) + (right.tracked ? 1 : 0.25);
            weightedTurn += turn * confidence;
            weight += confidence;
        }
        if (!hasContinuousSample) return;
        if (!weight) return;
        this.rotationRadians += weightedTurn / weight;
        const progress = Math.abs(this.rotationRadians);
        if (progress - this.rotationProgressRadians >= Math.PI / 24) {
            this.rotationProgressRadians = progress;
            this.stillStartTime = null;
            this.isStill = false;
            window.onWebcamSpinProgress?.();
        }
        // Skeleton uncertainty must not require the visitor to overshoot a
        // physical full turn. Allow a 15-degree return-to-start tolerance.
        const fullTurn = 2 * Math.PI - Math.PI / 12;
        if (Math.abs(this.rotationRadians) + 1e-6 >= fullTurn) {
            this.resetRotation();
            console.info('[Rotation] Full turn completed');
            window.onUserSpin?.({source:'kinect-v2-legacy'});
        }
    }
}
