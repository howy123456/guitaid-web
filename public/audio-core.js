/* Audio DSP: local-only pitch and chroma analysis. A4 = 440 Hz. */
(function(root){
'use strict';
const NAMES=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
const MAJOR=[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88];
const MINOR=[6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17];
function rms(samples){let sum=0,mean=0;for(const x of samples)mean+=x;mean/=samples.length||1;for(const x of samples)sum+=(x-mean)**2;return Math.sqrt(sum/(samples.length||1));}
function noteFromFrequency(hz){if(!(hz>0))return null;const midiFloat=69+12*Math.log2(hz/440),midi=Math.round(midiFloat);return {midi,pc:((midi%12)+12)%12,name:NAMES[((midi%12)+12)%12],octave:Math.floor(midi/12)-1,cents:Math.round((midiFloat-midi)*100),frequency:hz};}
function noteLabel(midi){return NAMES[((midi%12)+12)%12]+(Math.floor(midi/12)-1);}
// YIN cumulative mean normalized difference with sub-sample interpolation.
function detectPitch(raw,rate,minHz=65,maxHz=1200){
 const dec=Math.max(1,Math.floor(rate/16000)),sr=rate/dec,n=Math.min(2048,Math.floor(raw.length/dec));
 if(n<512)return null;const a=new Float32Array(n);let mean=0;
 for(let i=0;i<n;i++){for(let k=0;k<dec;k++)a[i]+=raw[i*dec+k]/dec;mean+=a[i];}mean/=n;
 for(let i=0;i<n;i++)a[i]-=mean;
 const level=rms(a);if(level<0.006)return null;
 const lo=Math.max(2,Math.floor(sr/maxHz)),hi=Math.min(Math.floor(sr/minHz),Math.floor(n/2)-1),span=n-hi;
 const diff=new Float64Array(hi+1),cm=new Float64Array(hi+1);let cumulative=0;
 cm[0]=1;
 for(let t=1;t<=hi;t++){let sum=0;for(let j=0;j<span;j++){const v=a[j]-a[j+t];sum+=v*v;}diff[t]=sum;cumulative+=sum;cm[t]=cumulative>0?sum*t/cumulative:1;}
 let tau=-1;
 for(let t=lo;t<hi;t++)if(cm[t]<0.13){while(t+1<=hi&&cm[t+1]<cm[t])t++;tau=t;break;}
 if(tau<0)return null;
 const quality=Math.max(0,1-cm[tau]);if(quality<0.86)return null;
 let precise=tau;if(tau>1&&tau<hi){const den=2*(2*cm[tau]-cm[tau-1]-cm[tau+1]);if(Math.abs(den)>1e-10)precise+=(cm[tau+1]-cm[tau-1])/den;}
 const frequency=sr/precise;if(frequency<minHz||frequency>maxHz)return null;
 return {...noteFromFrequency(frequency),quality,rms:level};
}
// Local spectral peaks, frequency interpolation, and harmonic attenuation.
function spectralChroma(db,rate,fftSize){
 const peaks=[],binHz=rate/fftSize,start=Math.max(2,Math.ceil(70/binHz)),end=Math.min(db.length-2,Math.floor(2400/binHz));
 let peak=-120;for(let i=start;i<=end;i++)if(db[i]>peak)peak=db[i];
 if(peak<-65)return {chroma:Array(12).fill(0),strength:0};
 for(let i=start;i<=end;i++)if(db[i]>Math.max(-75,peak-30)&&db[i]>db[i-1]&&db[i]>=db[i+1]){
  const den=db[i-1]-2*db[i]+db[i+1];const shift=Math.abs(den)>1e-6?Math.max(-.5,Math.min(.5,.5*(db[i-1]-db[i+1])/den)):0;
  const hz=(i+shift)*binHz,midi=69+12*Math.log2(hz/440);if(Math.abs(midi-Math.round(midi))>.4)continue;
  peaks.push({hz,midi:Math.round(midi),weight:Math.pow(10,(db[i]-peak)/20)});
 }
 const chroma=Array(12).fill(0);
 for(const p of peaks){let weight=p.weight;for(const lower of peaks)if(lower.hz<p.hz*.7&&lower.weight>p.weight*.5){const ratio=p.hz/lower.hz,h=Math.round(ratio);if(h>=2&&h<=5&&Math.abs(12*Math.log2(ratio/h))<.35)weight*=.4;}
 chroma[((p.midi%12)+12)%12]+=weight/Math.sqrt(p.hz/220);
 }
 const sum=chroma.reduce((a,b)=>a+b,0);return {chroma:sum?chroma.map(x=>x/sum):chroma,strength:sum};
}
function correlate(a,b){const ma=a.reduce((s,x)=>s+x,0)/12,mb=b.reduce((s,x)=>s+x,0)/12;let ab=0,aa=0,bb=0;for(let i=0;i<12;i++){ab+=(a[i]-ma)*(b[i]-mb);aa+=(a[i]-ma)**2;bb+=(b[i]-mb)**2;}return aa*bb>0?ab/Math.sqrt(aa*bb):0;}
function estimateKey(hist,validSeconds){
 const total=hist.reduce((a,b)=>a+b,0),max=Math.max(...hist),distinct=hist.filter(x=>x>=Math.max(.12,max*.14)).length;
 if(total<=0||validSeconds<6||distinct<4)return {status:'insufficient',distinct,candidates:[],reason:validSeconds<6?'可辨識的聲音還不足 6 秒，請多彈或多唱一段。':'音符種類不足；單音或單一和弦無法可靠判定調性。'};
 const candidates=[];for(let tonic=0;tonic<12;tonic++)for(const mode of ['major','minor']){const p=mode==='major'?MAJOR:MINOR;const rotated=hist.map((_,i)=>p[(i-tonic+12)%12]);candidates.push({tonic,mode,label:NAMES[tonic]+(mode==='major'?' 大調':' 小調'),score:correlate(hist,rotated)});}candidates.sort((a,b)=>b.score-a.score);
 const gap=candidates[0].score-candidates[1].score;
 const status=candidates[0].score<.5?'unclear':gap<.07?'ambiguous':'tentative';
 return {status,distinct,candidates:candidates.slice(0,3),gap,reason:status==='ambiguous'?'前兩個候選接近，可能是關係大小調或片段太短。':status==='unclear'?'這段聲音與大小調模型的符合程度偏低，請換一段清楚的旋律。':'這是片段的統計估計，請再用樂譜或完整樂句核對。'};
}
function robustRange(notes){if(notes.length<15)return null;const values=notes.map(n=>typeof n==='number'?n:n.midi).sort((a,b)=>a-b);const lo=values[Math.floor(values.length*.05)],hi=values[Math.min(values.length-1,Math.floor(values.length*.95))];return {low:lo,high:hi,lowLabel:noteLabel(lo),highLabel:noteLabel(hi)};}
root.GuitAudio={NAMES,MAJOR,MINOR,rms,noteFromFrequency,noteLabel,detectPitch,spectralChroma,estimateKey,robustRange};
if(typeof module!=='undefined'&&module.exports)module.exports=root.GuitAudio;
})(typeof globalThis!=='undefined'?globalThis:this);
