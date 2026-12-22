// No training samples: use native Kinect pelvis/chest orientations and a full-cycle rule.
(function(root) {
    const PI = Math.PI, TAU = 2 * PI, DEG = PI / 180;
    const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
    const dot = (a,b) => a.reduce((sum,v,i) => sum + v*b[i], 0);
    const sub = (a,b) => a.map((v,i) => v-b[i]);
    const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
    const normalize = v => { const n=Math.hypot(...v); return n>.00001?v.map(x=>x/n):null; };
    const midpoint = (a,b) => ['x','y','z'].map(key=>(a[key]+b[key])/2);
    function quaternion(q,allowInferred=false) {
        if (!(q?.tracked||(allowInferred&&q?.inferred)) || ![q.x,q.y,q.z,q.w].every(Number.isFinite)) return null;
        const n=Math.hypot(q.x,q.y,q.z,q.w);
        return n>.00001?[q.x/n,q.y/n,q.z/n,q.w/n]:null;
    }
    function rotate(q,v) {
        const axis=q.slice(0,3), t=cross(axis,v).map(x=>2*x), u=cross(axis,t);
        return v.map((x,i)=>x+q[3]*t[i]+u[i]);
    }
    const inverse = q => [-q[0],-q[1],-q[2],q[3]];

    class KinectTurnTracker {
        static VERSION = 'kinect-orientation-cycle-v1';
        constructor(options={}) {
            this.options={maxGapMs:1800,smoothMs:80,startStableMs:0,
                returnHoldMs:60,returnTolerance:10*DEG,maxRate:540*DEG,
                jumpSlack:8*DEG,reverseTolerance:45*DEG,...options};
            this.reset();
        }
        reset() {
            this.bodyId=null;this.calibration=null;this.lastValid=null;
            this.rawAngle=null;this.filteredAngle=null;this.unwrapped=0;
            this.stableSince=null;this.stableAngle=null;this.cycle=null;
        }
        clearCycle() { this.cycle=null; }
        snapshot(status,completed=null,advanced=false) {
            return {algorithm:KinectTurnTracker.VERSION,status,bodyId:this.bodyId,
                orientationSource:this.orientationSource??null,
                phase:this.cycle?.phase??0,
                netDegrees:this.cycle?(this.unwrapped-this.cycle.start)/DEG:0,
                completed,advanced};
        }
        calibrate(frame,pelvis,chest) {
            const j=frame.joints;
            const points=['leftShoulder','rightShoulder','leftHip','rightHip'].map(k=>j?.[k]);
            if(points.some(p=>!p||!(p.tracked||p.inferred)||![p.x,p.y,p.z].every(Number.isFinite))) return false;
            const up=normalize(sub(midpoint(points[0],points[1]),midpoint(points[2],points[3])));
            const side=normalize(['x','y','z'].map(k=>points[0][k]-points[1][k]));
            if(!up||!side) return false;
            const forward=normalize(cross(side,up));
            if(!forward) return false;
            const right=normalize(cross(up,forward));
            const hipSide=normalize(['x','y','z'].map(k=>points[2][k]-points[3][k]))||side;
            this.calibration={forward,right,
                pelvisLocal:rotate(inverse(pelvis),forward),
                hipBase:Math.atan2(-dot(hipSide,forward),dot(hipSide,right)),
                chestLocal:chest?rotate(inverse(chest),forward):null};
            return true;
        }
        heading(q,local) {
            const direction=rotate(q,local),c=this.calibration;
            const x=dot(direction,c.right),z=dot(direction,c.forward);
            return Math.hypot(x,z)>.3?Math.atan2(x,z):null;
        }
        update(frame,enabled=true) {
            if(!enabled)this.clearCycle();
            const now=frame?.timestampMs;
            if(!Number.isFinite(now)) return this.snapshot('invalid-time');
            if(this.lastValid!==null&&(now<this.lastValid||now-this.lastValid>this.options.maxGapMs)) this.reset();
            if(frame?.state!=='frame'||frame.bodyId==null) {
                if(!enabled)this.clearCycle();
                return this.snapshot('missing-body');
            }
            if(frame.bodyId!==this.bodyId){this.reset();this.bodyId=frame.bodyId;}
            if(this.lastValid!==null&&now<=this.lastValid) return this.snapshot('duplicate-frame');
            if(!frame.bodyOrientation)return this.snapshot('missing-native-body-orientation');
            const pelvis=quaternion(frame.bodyOrientation.pelvis,true);
            const chest=quaternion(frame.bodyOrientation.chest,true);
            if(!this.calibration&&(!pelvis||!frame.bodyOrientation.pelvis?.tracked))return this.snapshot('waiting-for-initial-orientation');
            if(!this.calibration&&!this.calibrate(frame,pelvis,chest)) return this.snapshot('waiting-for-torso');
            const left=frame.joints?.leftHip,right=frame.joints?.rightHip;
            if(!frame.bodyOrientation.pelvis?.tracked&&!frame.bodyOrientation.chest?.tracked&&!(left?.tracked&&right?.tracked))return this.snapshot('missing-reliable-source');
            const usable=p=>p&&(p.tracked||p.inferred)&&[p.x,p.y,p.z].every(Number.isFinite);
            const observed=usable(left)&&usable(right)?normalize(['x','y','z'].map(k=>left[k]-right[k])):null;
            let hipAngle=null;
            if(observed) {
                const axis=wrap(Math.atan2(-dot(observed,this.calibration.forward),dot(observed,this.calibration.right))-this.calibration.hipBase);
                const reference=this.rawAngle??0;
                // One continuous absolute hip heading; no confidence-weighted
                // addition of separate shoulder/hip angle increments.
                hipAngle=wrap(reference+Math.atan2(Math.sin(2*(axis-reference)),Math.cos(2*(axis-reference)))/2);
            }
            let angle=pelvis?this.heading(pelvis,this.calibration.pelvisLocal):null;
            let source='pelvis-quaternion';
            if(hipAngle!==null&&(angle===null||Math.abs(wrap(angle-hipAngle))>45*DEG)) {angle=hipAngle;source='hip-axis';}
            if(angle===null&&chest&&this.calibration.chestLocal) {angle=this.heading(chest,this.calibration.chestLocal);source='chest-quaternion';}
            if(angle===null)return this.snapshot('unusable-heading');
            this.orientationSource=source;
            const dt=this.lastValid===null?0:now-this.lastValid;
            if(this.rawAngle!==null&&Math.abs(wrap(angle-this.rawAngle))>this.options.maxRate*dt/1000+this.options.jumpSlack) {
                if(this.cycle)this.cycle.returnSince=null;
                return this.snapshot('orientation-jump');
            }
            const previous=this.filteredAngle;
            const gain=dt>0?1-Math.exp(-dt/this.options.smoothMs):1;
            this.filteredAngle=previous===null?angle:wrap(previous+gain*wrap(angle-previous));
            if(previous!==null)this.unwrapped+=wrap(this.filteredAngle-previous);
            this.rawAngle=angle;this.lastValid=now;
            if(this.stableAngle===null||Math.abs(wrap(this.filteredAngle-this.stableAngle))>6*DEG) {
                this.stableAngle=this.filteredAngle;this.stableSince=now;
            }
            if(!enabled){this.clearCycle();return this.snapshot('disabled');}
            if(!this.cycle) {
                if(now-this.stableSince<this.options.startStableMs)return this.snapshot('establishing-start');
                this.cycle={start:this.unwrapped,direction:0,phase:0,
                    returnSince:null,furthest:0,reported:0};
                return this.snapshot('armed');
            }
            const c=this.cycle,net=this.unwrapped-c.start;
            if(!c.direction) {
                if(Math.abs(net)<25*DEG)return this.snapshot('armed');
                c.direction=Math.sign(net);
            }
            const progress=c.direction*net;
            if(c.furthest-progress>this.options.reverseTolerance) {
                this.clearCycle();this.stableSince=now;
                return this.snapshot('reversed');
            }
            c.furthest=Math.max(c.furthest,progress);
            const advanced=c.furthest-c.reported>=10*DEG;
            if(advanced)c.reported=c.furthest;
            // Crossing an accepted continuous trajectory is sufficient. Visitors
            // do not have to hold three exact side/back poses to count a turn.
            while(c.phase<3&&progress>=(c.phase+1)*PI/2)c.phase++;
            const tolerance=this.options.returnTolerance;
            const returned=c.phase===3&&progress>=TAU-tolerance&&
                Math.abs(wrap(this.filteredAngle-c.start))<=tolerance;
            // c.start is an unwrapped value, but wrap() makes its comparison periodic.
            if(returned) {
                c.returnSince??=now;
                if(now-c.returnSince>=this.options.returnHoldMs) {
                    const event={source:KinectTurnTracker.VERSION,bodyId:this.bodyId,
                        direction:c.direction,netDegrees:progress/DEG,timestampMs:now,
                        phases:['start','side','opposite','other-side','start']};
                    this.clearCycle();this.stableSince=now;this.stableAngle=this.filteredAngle;
                    return this.snapshot('completed',event,true);
                }
            } else c.returnSince=null;
            if(progress>TAU+30*DEG){this.clearCycle();this.stableSince=now;return this.snapshot('return-not-confirmed');}
            return this.snapshot('turning',null,advanced);
        }
    }
    root.KinectTurnTracker=KinectTurnTracker;
    if(typeof module!=='undefined'&&module.exports)module.exports={KinectTurnTracker};
})(globalThis);
