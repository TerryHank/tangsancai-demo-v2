// A display estimate is never input to a gesture, the standby gate or clothing.
const KINECT_PARTS = ['Shoulder', 'Hip', 'Elbow', 'Wrist'];
const KINECT_PARENT = { Hip: 'Shoulder', Elbow: 'Shoulder', Wrist: 'Elbow' };
const validJoint = p => p && (p.tracked || p.inferred) &&
    Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z) && p.z > 0;
const validPixel = p => Number.isFinite(p?.x) && Number.isFinite(p?.y);
const distance3 = (p, q) => Math.hypot(p.x-q.x, p.y-q.y, p.z-q.z);
const mix = (a, b, t) => a + (b-a)*t;

// Estimate the camera's vertical in the YZ plane from several torso samples.
// Use only measured torso pairs. An individual crouch cannot redefine "up".
class InclinedTorso {
    constructor() {
        this.slopes=[];
        this.pitch=0;
        this.time=null;
        this.speed=0;
    }

    observe(raw, time) {
        const [a,b,c,d]=[raw.leftShoulder,raw.rightShoulder,raw.leftHip,raw.rightHip];
        const l=raw.leftElbow,r=raw.rightElbow;
        if (validJoint(l)&&validJoint(r)&&(l.tracked||r.tracked)&&distance3(l,r)>0.15) {
            const x=l.x-r.x,z=(l.y-r.y)*Math.sin(this.pitch)+(l.z-r.z)*Math.cos(this.pitch);
            const angle=Math.atan2(z,x);
            const prev=this.elbows;
            if (prev && time>prev.time && time-prev.time<=100) {
                const delta=angle-prev.angle;
                const direct=Math.atan2(Math.sin(delta),Math.cos(delta));
                // Near a quarter turn prefer continuity with the previous direction.
                const step=Math.abs(direct)<1.9 && direct*prev.step>0 ? direct :
                    Math.atan2(Math.sin(2*delta),Math.cos(2*delta))/2;
                this.elbows={angle,step,time,total:prev.total+step,start:prev.start};
            } else this.elbows={angle,step:0,time,total:0,start:time};
        }
        if (![a,b,c,d].every(validJoint)) {
            this.interrupted=true;
            return null;
        }
        const y=c.y+d.y-a.y-b.y,z=a.z+b.z-c.z-d.z;
        if (y>0.4 && [a,b,c,d].every(v=>v.tracked)) {
            this.slopes.push(Math.atan2(z,y));
            if (this.slopes.length>45) this.slopes.shift();
            const sorted=this.slopes.slice().sort((x,y)=>x-y);
            const angle=sorted[Math.floor(sorted.length/2)];
            this.pitch=this.slopes.length<=3 ? angle : mix(this.pitch,angle,0.04);
        }
        const sin=Math.sin(this.pitch),cos=Math.cos(this.pitch);
        const yaw=(l,r)=>Math.atan2((l.y-r.y)*sin+(l.z-r.z)*cos,l.x-r.x);
        const shoulder=yaw(a,b), hip=yaw(c,d);
        // Align the two undirected lines before taking their mean.
        const fold=x=>Math.atan2(Math.sin(2*x),Math.cos(2*x))/2;
        const heading=shoulder+fold(hip-shoulder)/2;
        const elapsed=time-this.time;
        let reject=false;
        const support=this.elbows;
        let bridge=false;
        let gapTurn=null;
        if (this.time!==null && elapsed>=90 && elapsed<=720 && support &&
            support.start===this.lastElbows?.start && time-support.time<=70 &&
            this.time-this.lastElbows.time<=70) {
            const arc=support.total-this.lastElbows.total;
            const change=arc+fold(heading-this.heading-arc);
            if (Math.abs(change-arc)<1.2 && Math.abs(change)<0.020*elapsed &&
                (Math.abs(change)<Math.PI/2 || Math.sign(arc)===Math.sign(change))) {
                if (this.interrupted) gapTurn=change;
                this.heading+=change;
                this.speed=Math.max(-0.007,Math.min(0.007,change/elapsed));
                bridge=true;
            }
        }
        if (!bridge && (this.time===null || elapsed>150 || elapsed<=0)) {
            this.heading=heading;
            this.speed=0;
        } else if (!bridge) {
            const predicted=this.heading+this.speed*elapsed;
            const delta=fold(heading-predicted);
            // A sudden quarter-turn may be a depth fit to occluded limbs.
            // Wait for the next measurement instead of accumulating it.
            if (Math.abs(delta)>0.54 && elapsed<82) {
                reject=true;
            } else {
                const next=predicted+delta;
                this.speed=mix(this.speed,Math.max(-0.014,Math.min(0.014,(next-this.heading)/elapsed)),0.55);
                this.heading=next;
            }
        }
        if (!reject) {
            this.time=time;
            this.interrupted=false;
            this.lastElbows=this.elbows;
        }
        const swap=angle=>Math.cos(angle-this.heading)<0;
        return {reject,bridge,gapTurn,elapsed,heading:this.heading,shoulder:swap(shoulder),hip:swap(hip)};
    }
}

class KinectJointStabilizer {
    constructor() { this.reset(); }

    reset() {
        this.bodyId = null;
        this.lastTime = null;
        this.spatial = new Map();
        this.screen = new Map();
        this.links = new Map();
        this.faded = new Set();
        this.reversed = {};
        this.focal = null;
        this.torso=new InclinedTorso();
    }

    // Use the last measured 3D axes, not left-to-right image order. A real turn
    // moves through profile continuously. A label swap reverses an axis abruptly.
    axisVote(part, joints, time) {
        const a = this.spatial.get('left'+part), b = this.spatial.get('right'+part);
        const l = joints['left'+part], r = joints['right'+part];
        if (!a || !b || time-Math.min(a.time,b.time)>150) return 0;
        if (!validJoint(l) || !validJoint(r)) {
            const single=validJoint(l) ? l : r;
            if (!validJoint(single)) return 0;
            const difference=distance3(single,b.point)-distance3(single,a.point);
            return Math.abs(difference)>0.08 ? Math.sign(difference)*(single===l?1:-1)*0.5 : 0;
        }
        const x=l.x-r.x, z=l.z-r.z, px=a.raw.x-b.raw.x, pz=a.raw.z-b.raw.z;
        const norm=Math.hypot(x,z)*Math.hypot(px,pz);
        if (norm < 0.0025) return 0;
        return (x*px+z*pz)/norm * (l.tracked && r.tracked ? 1 : 0.35);
    }

    // Match entire limb pairs. Do not relabel crossed wrists merely because
    // they cross the midline: the alternate match must fit the parents too.
    limbSwap(part, raw, corrected, fallback, time) {
        const a=raw['left'+part], b=raw['right'+part];
        if (!validJoint(a) || !validJoint(b)) return fallback;
        const cost = (side, p) => {
            const name=side+part, prev=this.spatial.get(name);
            const parent=corrected[side+KINECT_PARENT[part]];
            const length=this.links.get(name)?.length;
            if (!prev || time-prev.time>150 || !validJoint(parent) || !length) return null;
            // Cap the history penalty so crossed labels cannot lock in a
            // physically impossible arm length for the rest of a session.
            const anchor=this.spatial.get(side+KINECT_PARENT[part])?.raw ?? parent;
            return Math.min(0.16,distance3(p,prev.point)) + 2*Math.abs(distance3(p,anchor)-length);
        };
        const scores=[cost('left',a),cost('right',b),cost('left',b),cost('right',a)];
        if (scores.includes(null)) return fallback;
        const difference=scores[0]+scores[1]-scores[2]-scores[3];
        return Math.abs(difference)>0.15 ? difference>0 : fallback;
    }

    // Learn the conversion from camera-space offsets to image offsets from
    // this participant's measured projections. Pixels use image-height units.
    learnProjection(joints, pixels) {
        const estimates=[];
        for (const [a,b] of [['leftShoulder','rightShoulder'],['leftShoulder','leftHip'],['rightShoulder','rightHip']]) {
            const p=joints[a], q=joints[b], u=pixels[a], v=pixels[b];
            if (!validJoint(p) || !validJoint(q) || !p.tracked || !q.tracked || !validPixel(u) || !validPixel(v)) continue;
            const span=Math.hypot(p.x/p.z-q.x/q.z,p.y/p.z-q.y/q.z);
            if (span>0.04) estimates.push(Math.hypot((u.x-v.x)*16/9,u.y-v.y)/span);
        }
        if (!estimates.length) return;
        estimates.sort((a,b)=>a-b);
        const focal=estimates[Math.floor(estimates.length/2)];
        if (focal>0 && Number.isFinite(focal)) this.focal=mix(this.focal ?? focal,focal,0.1);
    }

    // Keep the last reliable bone and a damped, relative velocity. Neither a
    // prediction nor a missing observation refreshes its age or learned length.
    observeLink(name, p, parent, pixel, anchor, time) {
        const length=distance3(p,parent), prev=this.links.get(name);
        const dx=pixel.x-anchor.x, dy=pixel.y-anchor.y;
        if (!(length>0)) return;
        const dt=prev ? time-prev.time : 0;
        const moving=dt>0 && dt<=100;
        const vx=moving ? mix(prev.vx,(dx-prev.dx)/dt,0.35) : 0;
        const vy=moving ? mix(prev.vy,(dy-prev.dy)/dt,0.35) : 0;
        this.links.set(name,{dx,dy,vx,vy,time,depth:parent.z,
            length:prev ? mix(prev.length,Math.min(length,prev.length*1.2),0.12) : length});
    }

    estimate(name, joint, parent, anchor, time) {
        const link=this.links.get(name);
        if (!link || !validJoint(parent) || !anchor || !this.focal) return null;
        const age=time-link.time;
        const lifetime=validJoint(joint) && joint.inferred ? 650 : 260;
        if (age>=lifetime) return null;
        const horizon=60*(1-Math.exp(-age/60));
        const ratio=link.depth/parent.z;
        let dx=(link.dx+link.vx*horizon)*ratio, dy=(link.dy+link.vy*horizon)*ratio;
        if (validJoint(joint) && joint.inferred) {
            const weight=Math.min(0.4,age/480);
            dx=mix(dx,this.focal*(joint.x/joint.z-parent.x/parent.z)*9/16,weight);
            dy=mix(dy,this.focal*(joint.y/joint.z-parent.y/parent.z),weight);
        }
        const maxSpan=this.focal*link.length*1.2/parent.z;
        const scale=Math.min(1,maxSpan/Math.max(1e-6,Math.hypot(dx*16/9,dy)));
        return {x:anchor.x+dx*scale,y:anchor.y+dy*scale,
            opacity:Math.min(anchor.opacity ?? 1,1,(lifetime-age)/160)};
    }

    // Slow down small tremors and unconfirmed jumps. Two consecutive samples
    // moving in the same direction raise the gain, without buffering video.
    smooth(history, name, raw, time, scale, spatial, observed = true, depth = 2.4) {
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
            // A second consistent observation distinguishes fast dancing from
            // a one-frame spike. Catch up quickly once direction is confirmed.
            const confirmed = observed && prev.measured && distance2 > 0 ?
                Math.min(1, 2 * consistent / distance2) : 0;
            const visualRate = prev.recovering ? 25 : 40;
            const rate = spatial ? 8 / deviation + 80 * motion :
                (8 / deviation + visualRate * motion) / Math.sqrt(deviation) +
                (prev.recovering ? 26 : 32) * confirmed * motion * (1 - 1 / deviation);
            // Raise the speed budget only after sustained measured movement.
            // Corrections on reappearance and isolated spikes remain bounded.
            const catchingUp = prev.recovering && confirmed > 0.5;
            const pace = observed && (prev.streak >= 2 || catchingUp) ? 2 : (observed ? 0.70 : 0.65);
            const distanceScale = Math.min(1, 2.4 / depth);
            const step = Math.min(pace * dt, prev.streak >= 5 ? 0.065 : 0.042);
            const budget = spatial ? 1 : step * distanceScale / Math.sqrt(distance2 || 1e-12);
            const gain = Math.min(budget, 1 - Math.exp(-dt * rate));
            point = { ...raw, x: p.x + dx * gain, y: p.y + dy * gain };
            if (spatial) point.z = p.z + dz * gain;
            else if (this.torso.pitch>0.13) {
                // Bound screen speed independently of the color resolution.
                const length=Math.hypot(dx*16/9,dy)*gain;
                const maxStep=Math.min(0.044,1.20*dt);
                const factor=length>maxStep ? maxStep/length : 1;
                const blend=0.22;
                // Use recent velocity only while following an uninterrupted track.
                point.x=p.x+(1-blend)*dx*gain*factor+blend*(prev.du||0);
                point.y=p.y+(1-blend)*dy*gain*factor+blend*(prev.dv||0);
            }
        }
        const moving = !spatial && observed && prev?.measured && time-prev.time<=80 &&
            Math.hypot((raw.x-prev.point.x)*16/9,raw.y-prev.point.y)>0.012;
        history.set(name, { raw, point, time, measured: observed, streak:moving ? prev.streak+1 : 0,
            du:prev && time-prev.time<=80 ? point.x-prev.point.x : 0,
            dv:prev && time-prev.time<=80 ? point.y-prev.point.y : 0 });
        return point;
    }

    update(frame) {
        const time=frame.timestampMs;
        if (this.lastTime!==null && (time<=this.lastTime || time-this.lastTime>150 ||
            (frame.bodyId!=null && this.bodyId!==frame.bodyId))) this.reset();
        const previewJoints={};
        if (frame.bodyId==null || !frame.joints) {
            for (const [name,s] of this.screen) {
                if (time-s.observed<=150) previewJoints[name]=s.point;
            }
            return {...frame, joints:null, previewJoints};
        }
        this.bodyId=frame.bodyId;
        this.lastTime=time;
        const raw=frame.joints, pixels=frame.colorJoints || {};
        const pose=frame.device==='azure' ? this.torso.observe(raw,time) : null;
        this.angled=frame.device==='azure' && this.torso.pitch>0.30;
        const orientation=this.angled ? pose : null;
        if (pose?.reject) {
            for (const [name,s] of this.screen) {
                if (time-s.time<=100 && time-s.observed<=650) previewJoints[name]=s.point;
            }
            return {...frame,previewJoints,unstableTorso:true};
        }
        const shoulder=this.axisVote('Shoulder',raw,time);
        const hip=this.axisVote('Hip',raw,time);
        this.learnProjection(raw,pixels);
        const joints={}, observed=new Set();
        for (const part of KINECT_PARTS) {
            const axis=part==='Shoulder'?shoulder:hip;
            const arm=part==='Elbow' || part==='Wrist';
            const fallback=this.reversed[part] ?? (shoulder+hip<0);
            const swap=arm ? this.limbSwap(part,raw,joints,this.reversed.Shoulder,time) :
                (orientation ? (part==='Shoulder'?orientation.shoulder:orientation.hip) :
                    (Math.abs(axis)>0.25 ? axis<0 : fallback));
            this.reversed[part]=swap;
            for (const side of ['left','right']) {
                const name=side+part;
                const source=(swap ? (side==='left'?'right':'left') : side)+part;
                const joint=raw[source], pixel=pixels[source];
                const parentName=KINECT_PARENT[part] ? side+KINECT_PARENT[part] : null;
                const parent=joints[parentName], anchor=previewJoints[parentName];
                const previous=this.screen.get(name);
                const torso=!arm;
                if (joint) {
                    joints[name]=validJoint(joint)
                        ? this.smooth(this.spatial,name,joint,time,torso?0.04:0.03,true) : joint;
                }
                const measured=validJoint(joint) && joint.tracked && validPixel(pixel);
                const estimate=measured || !previous ? null : this.estimate(name,joints[name],parent,anchor,time);
                if (measured || estimate) {
                    const input=measured ? pixel : {x:estimate.x, y:estimate.y};
                    const scale=torso ? 0.017 : (measured ? 0.014 : 0.007);
                    const depth=measured ? joint.z : parent.z;
                    let point=this.smooth(this.screen,name,input,time,scale,false,measured,depth);
                    const s=this.screen.get(name);
                    s.observed=measured ? time : previous?.observed ?? time;
                    s.recovering=!measured || (previous?.recovering &&
                        Math.hypot((point.x-input.x)*16/9,point.y-input.y)>scale);
                    if (measured) observed.add(name);
                    if (measured && observed.has(parentName)) {
                        this.observeLink(name,joints[name],parent,point,anchor,time);
                    }
                    const dt=previous ? Math.min(time-previous.time,40) : 0;
                    const target=estimate?.opacity ?? 1;
                    const opacity=previous ? Math.min(target,(previous.point.opacity ?? 1)+dt/120) :
                        (this.faded.has(name) ? 0.2 : target);
                    this.faded.delete(name);
                    if (opacity<1) point={...point,opacity};
                    previewJoints[name]=s.point=point;
                } else if (previous) {
                    const age=time-previous.observed;
                    if (age<=150) {
                        // Keep display time and observation time separate across a gap.
                        previous.time=time;
                        previous.raw=previous.point;
                        previous.measured=false;
                        previous.streak=0;
                        previous.recovering=true;
                        previewJoints[name]=previous.point;
                    }
                    else {
                        this.screen.delete(name);
                        this.faded.add(name);
                    }
                }
            }
        }
        // At low pitch keep the original angle estimator. Only forward a recovery
        // hint after missing observations, never substitute the preview points.
        const gapHint=!orientation && pose?.gapTurn!=null ? pose : null;
        return {...frame,joints,previewJoints,orientation,gapHint};
    }
}

// Opening requires fresh observations of one participant inside the visible crop.
// The five-second grace period during a dance is intentionally separate.
class StandbyPresence {
    reset() {
        this.candidate = null;
        this.confirmed = false;
    }

    // During playback keep the participant, even when they turn or step sideways.
    select(frame, crop, activeId) {
        const bodies = frame.bodyId == null ? [] : [frame];
        for (const other of frame.alternatives || []) {
            bodies.push({ ...frame, bodyId: other.id, joints: other.joints, colorJoints: other.colorJoints });
        }
        const empty = { ...frame, bodyId: null, joints: null, colorJoints: null };
        if (!crop) {
            if (activeId == null) return frame;
            return bodies.find(b => b.bodyId === activeId) || empty;
        }
        let best = null;
        let nearest = Infinity;
        for (const body of bodies) {
            const j = body.joints, a = body.colorJoints?.leftShoulder, b = body.colorJoints?.rightShoulder;
            if (body.bodyId == null || !j?.leftShoulder?.tracked || !j.rightShoulder?.tracked || !a || !b) continue;
            if (![a.x, a.y, b.x, b.y].every(Number.isFinite)) continue;
            if (Math.abs(a.x + b.x - 1) > crop.width || Math.abs(a.y + b.y - 1) > crop.height) continue;
            if (!['leftElbow','rightElbow','leftHip','rightHip'].some(name => j[name]?.tracked)) continue;
            const depth = (j.leftShoulder.z + j.rightShoulder.z) / 2;
            if (body.device !== 'yolo26' && !(Number.isFinite(depth) && depth > 0)) continue;
            if (body.bodyId === this.candidate?.id) return body;
            if (!best || depth < nearest) {
                best = body;
                nearest = depth;
            }
        }
        return best || empty;
    }

    observe(frame, arrival) {
        if (frame.bodyId == null || !Number.isFinite(frame.timestampMs)) {
            this.reset();
            return false;
        }
        const a = frame.joints.leftShoulder, b = frame.joints.rightShoulder;
        const x = (a.x+b.x)/2, y = (a.y+b.y)/2;
        const z = frame.device === 'yolo26' ? 0 : (a.z+b.z)/2;
        const now = frame.timestampMs;
        const p = this.candidate;
        // Use shoulder-centre position, not wrist motion. Kinect reports metres,
        // while the webcam supplies normalized image coordinates.
        const tolerance = frame.device === 'yolo26' ? 0.06 : 0.18;
        if (!p || p.id !== frame.bodyId || now <= p.last || now - p.last > 200 ||
            arrival < p.arrival || arrival - p.arrival > 200 ||
            Math.hypot(x-p.x, y-p.y, z-p.z) > tolerance) {
            this.candidate = { id: frame.bodyId, x, y, z, start: now, first: arrival, last: now, arrival };
            this.confirmed = false;
            return false;
        }
        p.last = now;
        p.arrival = arrival;
        this.confirmed = now - p.start >= 1500 && arrival - p.first >= 1500;
        return this.confirmed;
    }
}

class MotionCaptureEngine {
    constructor({ onFrame, onStatus, standbyCrop }) {
        this.standbyCrop = standbyCrop;
        this.presence = new StandbyPresence();
        this.onFrame = onFrame;
        this.onStatus = onStatus;
        this.isPaused = false;
        this.isPoseTriggerMode = false;
        this.rotationSupported = true;
        this.activePoseKey = 'optimal_1';
        this.isAbsent = true;
        this.stabilizer = new KinectJointStabilizer();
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
        this.rotationSamples = {};
        this.elbowTrack = null;
        this.turnTime = null;
        this.turnRate = null;
        this.pendingTurn = null;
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
        this.presence.reset();
        this.stabilizer.reset();
        if (!this.isAbsent) window.onUserStill?.(true);
        this.isAbsent = true;
        this.bodyId = null;
        this.missingSince = null;
        this.resetActivity();
    }

    processFrame(frame, image) {
        const crop = this.standbyCrop?.(frame);
        if (this.standbyCrop) frame = this.presence.select(frame, crop, this.bodyId);
        if (crop && frame.bodyId == null && !this.isAbsent) {
            // Immediately cancel opening and colour matching, but let the overlay
            // expire independently on a brief gap. A different ID still resets it.
            this.presence.reset();
            window.onUserStill?.(true);
            this.isAbsent = true;
            this.resetActivity();
        }
        this.rotationSupported = frame.rotationSupported !== false;
        // Gesture timing requires a fresh measured wrist, never a held preview point.
        const gestureJoints = frame.joints;
        if (!this.isPaused && frame.bodyId != null && frame.bodyId !== this.bodyId) {
            this.markAbsent();
            this.bodyId = frame.bodyId;
        }
        const open = crop && this.presence.observe(frame, performance.now());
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
        if (open) window.onUserDetected?.();
        if (!frame.unstableTorso) this.checkActivity(frame.joints, now,
            frame.device === 'azure' || frame.device === 'v2' ? gestureJoints : null,frame.orientation,frame.gapHint);
        if (this.isPoseTriggerMode) this.checkGesture(gestureJoints, now);
    }

    checkGesture(joints, now) {
        const changeMaterial = this.activePoseKey === 'spread_arms';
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

    checkActivity(joints, now, measured, orientation, gapHint) {
        if (this.rotationSupported) this.checkRotation(joints, now, measured, orientation, gapHint);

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

    // Anatomical labels can reverse, so an axis repeats after half a turn.
    axisStep(delta) {
        return Math.atan2(Math.sin(2*delta), Math.cos(2*delta))/2;
    }

    // Use only measured elbows to distinguish possible half-turns across a
    // torso dropout. This reference is never added directly to spin progress.
    trackElbows(measured, now) {
        const a=measured?.leftElbow, b=measured?.rightElbow;
        const prev=this.elbowTrack;
        this.elbowTrack=null;
        if (!a?.tracked || !b?.tracked) return;
        const x=a.x-b.x, z=a.z-b.z;
        if (!Number.isFinite(x+z) || Math.hypot(x,z)<0.14) return;
        const angle=Math.atan2(z,x);
        const step=prev ? this.axisStep(angle-prev.angle) : 0;
        if (prev && now>prev.now && now-prev.now<=100 && Math.abs(step)<Math.PI/3) {
            this.elbowTrack={angle,now,start:prev.start,total:prev.total+step};
        } else {
            this.elbowTrack={angle,now,start:now,total:0};
        }
    }

    checkRotation(joints, now, measured, orientation, gapHint) {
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
        this.trackElbows(measured, now);
        const elapsed=this.turnTime===null ? 0 : now-this.turnTime;
        const bridged=orientation?.bridge && elapsed===orientation.elapsed &&
            Object.values(this.rotationSamples).every(v=>v.leveled);
        const recovery=gapHint && elapsed===gapHint.elapsed ? gapHint.gapTurn : null;
        const gap=measured && !bridged && recovery===null && elapsed>=90 && elapsed<=700;
        let weightedTurn = 0;
        let weight = 0;
        let elbowArc=null;
        let hasAxis=false;
        for (const part of ['Shoulder', 'Hip']) {
            const left = joints['left' + part];
            const right = joints['right' + part];
            const usable = joint => joint && (joint.tracked || joint.inferred) &&
                Number.isFinite(joint.x) && Number.isFinite(joint.z);
            if (!usable(left) || !usable(right)) continue;
            const x = left.x - right.x;
            const z = left.z - right.z;
            if (Math.hypot(x, z) < 0.05) continue;
            const angle = orientation ? orientation.heading : Math.atan2(z, x);
            const previous = this.rotationSamples[part];
            this.rotationSamples[part] = {angle, now, elbow:this.elbowTrack,leveled:!!orientation};
            hasAxis=true;
            if (!previous || now <= previous.now || now - previous.now > 1000) continue;
            // The shoulder/hip line is an axis: a left/right label swap rotates
            // it by PI without physical motion. Unwrap modulo PI, not 2*PI.
            let turn=orientation && previous.leveled && (bridged || now-previous.now<=150) ?
                angle-previous.angle : this.axisStep(angle-previous.angle);
            if (measured && previous.now!==this.turnTime) {
                // The other torso axis already covered part of this interval.
                // Resume this axis next frame rather than counting twice.
                continue;
            }
            // Choose the half-turn consistent with both elbows and the resumed
            // torso. Keep the exact shoulder/hip displacement within that turn.
            if (recovery!==null) turn+=Math.round((recovery-turn)/Math.PI)*Math.PI;
            if (gap && previous.elbow && this.elbowTrack?.start===previous.elbow.start) {
                elbowArc=this.elbowTrack.total-previous.elbow.total;
            }
            // Near 90 degrees the two axes can land on opposite sides of
            // the wrapping boundary. Align them before averaging.
            if (gap && weight) {
                const first=weightedTurn/weight;
                turn=first+this.axisStep(turn-first);
            }
            const confidence = (left.tracked ? 1 : 0.25) + (right.tracked ? 1 : 0.25);
            weightedTurn += turn * confidence;
            weight += confidence;
        }
        if (!hasAxis) return;
        this.turnTime=now;
        if (!weight) {
            this.turnRate=null;
            this.pendingTurn=null;
            return;
        }
        let step=weightedTurn/weight;
        let elbowEvidence=false;
        if (gap) {
            step=this.axisStep(step);
            this.pendingTurn=null;
            if (elbowArc!==null && Math.sign(elbowArc)===Math.sign(this.turnRate) &&
                Math.abs(elbowArc)>Math.PI/6 &&
                (Math.abs(this.turnRate)>0.0015 || Math.abs(elbowArc)>Math.PI/3)) {
                const projected=this.turnRate*elapsed;
                const reference=Math.abs(projected)>Math.abs(elbowArc) ? elbowArc*0.6+projected*0.4 : elbowArc;
                const resolved=step+Math.round((reference-step)/Math.PI)*Math.PI;
                if (Math.abs(resolved)<=elapsed*0.020 && Math.abs(resolved-reference)<1.5 &&
                    (elapsed<=500 || (Math.abs(elbowArc)>Math.PI && Math.abs(this.turnRate)>0.0015))) {
                    step=resolved;
                    elbowEvidence=true;
                }
            }
        }
        if (gap && elapsed<=350 && !elbowEvidence && Math.abs(this.turnRate)>0.0005) {
            // If even the elbows disappear, wait for two new torso samples.
            this.pendingTurn={before:this.turnRate,elapsed,step,now,rates:[]};
        } else if (this.pendingTurn) {
            const p=this.pendingTurn;
            if (elapsed<=0 || elapsed>85 || now-p.now>180 || step*p.before<=0) {
                this.pendingTurn=null;
            } else {
                p.rates.push(step/elapsed);
                if (p.rates.length>=2) {
                    const after=(p.rates[0]+p.rates[1])/2;
                    const expected=(p.before+after)*p.elapsed/2;
                    const correction=Math.round((expected-p.step)/Math.PI)*Math.PI;
                    // Near acceleration or braking one end may be slow. Require
                    // consistent direction and at least one fast observation.
                    const fast=Math.max(Math.abs(p.before),Math.abs(after))>0.004;
                    if (fast && Math.abs(after)>0.0002 && Math.abs(correction)===Math.PI &&
                        Math.abs(expected-p.step-correction)<1.30 &&
                        Math.abs(p.step+correction)<0.020*p.elapsed) step+=correction;
                    this.pendingTurn=null;
                }
            }
        }
        if (elapsed>0 && elapsed<90) {
            const rate=this.axisStep(weightedTurn/weight)/elapsed;
            this.turnRate=this.turnRate===null ? rate : this.turnRate*0.35+rate*0.65;
        } else this.turnRate=null;
        this.rotationRadians+=step;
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
            window.onUserSpin?.();
        }
    }
}
