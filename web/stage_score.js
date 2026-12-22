// Soundtrack for the square edition. The reveal is two original clips joined at frame 120.
function stageCues(path) {
    if (!path) return [];
    const stem = path.split('/').pop().replace(/(?:_special)?\.mp4$/, '');
    const cue = (name, at = 0) => ({file: 'assets/audio/1872/' + name + '.mp3', at});
    if (stem.startsWith('reveal_')) return [cue('reveal'), cue('prelude', 120 / 30)];
    if (stem.endsWith('_outro')) return [cue('outro')];
    if (stem.endsWith('_dance')) return [cue('color_dance')];
    if (stem.endsWith('_to_big')) return [cue('color_to_big')];
    if (stem.startsWith('stripe_to_')) return [cue('stripe_to_color')];
    return [cue(stem)];
}

function scoreLayers(path) {
    const cues = stageCues(path);
    if (path.endsWith('_special.mp4')) {
        const effect = path.split('/').pop().replace(/\.mp4$/, '.wav');
        cues.push({file: 'assets/audio/1872/effects/' + effect, at: 0, effect: true});
    }
    return cues;
}

globalThis.StageScore = class {
    constructor(button) {
        this.button = button;
        this.context = new AudioContext();
        this.gain = this.context.createGain();
        this.gain.gain.value = 0.6;
        this.gain.connect(this.context.destination);
        this.buffers = new Map();
        this.nodes = [];
        this.epoch = 0;
        this.context.onstatechange = () => {
            this.button.hidden = this.context.state === 'running';
            if (this.button.hidden && this.player && !this.player.paused) this.sync(this.player);
        };
        this.button.hidden = this.context.state === 'running';
    }

    unlock() {
        this.context.resume().catch(err => console.warn('无法开启声音', err));
    }

    load(file) {
        if (!this.buffers.has(file)) {
            const task = fetch(file).then(response => {
                if (!response.ok) throw new Error(file + ' HTTP ' + response.status);
                return response.arrayBuffer();
            }).then(bytes => this.context.decodeAudioData(bytes)).catch(error => {
                this.buffers.delete(file);
                console.error('配乐加载失败', error);
                return null;
            });
            this.buffers.set(file, task);
        }
        return this.buffers.get(file);
    }

    prepare(path) {
        for (const cue of scoreLayers(path)) this.load(cue.file);
    }

    stop() {
        this.epoch++;
        this.player = null;
        for (const node of this.nodes) {
            node.stop();
            node.disconnect();
        }
        this.nodes = [];
    }

    async sync(player) {
        this.stop();
        this.player = player;
        if (this.context.state !== 'running') {
            this.button.hidden = false;
            return;
        }
        const epoch = this.epoch;
        const cues = scoreLayers(player.getAttribute('src'));
        const buffers = await Promise.all(cues.map(c => this.load(c.file)));
        if (epoch !== this.epoch || player.paused || player.ended) return;
        const now = this.context.currentTime;
        const pos = player.currentTime;
        for (const [i, cue] of cues.entries()) {
            const buffer = buffers[i];
            if (!buffer) continue;
            const next = cues[i + 1];
            const end = next && !next.effect ? next.at : player.duration;
            const span = end - cue.at;
            if (end <= pos || !Number.isFinite(span) || span <= 0) continue;
            // Preserve pitch. The video clock cuts the preceding cue at each boundary.
            const rate = player.loop ? buffer.duration / span : 1;
            if (!player.loop && pos - cue.at >= buffer.duration) continue;
            const node = this.context.createBufferSource();
            node.buffer = buffer;
            node.playbackRate.value = rate;
            node.loop = player.loop;
            node.connect(cue.effect ? this.context.destination : this.gain);
            node.start(now + Math.max(0, cue.at - pos), Math.max(0, pos - cue.at) * rate);
            if (!player.loop) node.stop(now + end - pos);
            this.nodes.push(node);
        }
    }
};
