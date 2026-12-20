(function(root){'use strict';const C=root.CoachCore;
const FRETS={C:[-1,3,2,0,1,0],Db:[-1,4,6,6,6,4],D:[-1,-1,0,2,3,2],Eb:[-1,6,5,3,4,3],E:[0,2,2,1,0,0],F:[-1,-1,3,2,1,1],'F#':[2,4,4,3,2,2],G:[3,2,0,0,0,3],Ab:[4,6,6,5,4,4],A:[-1,0,2,2,2,0],Bb:[-1,1,3,3,3,1],B:[-1,2,4,4,4,2],Cm:[-1,3,5,5,4,3],Dbm:[-1,4,6,6,5,4],Dm:[-1,-1,0,2,3,1],Ebm:[-1,6,8,8,7,6],Em:[0,2,2,0,0,0],Fm:[1,3,3,1,1,1],'F#m':[2,4,4,2,2,2],Gm:[3,5,5,3,3,3],Abm:[4,6,6,4,4,4],Am:[-1,0,2,2,1,0],Bbm:[-1,1,3,3,2,1],Bm:[-1,-1,4,4,3,2]};
function validChart(chart){return !!chart&&Array.isArray(chart.cells)&&chart.cells.length>0&&chart.cells.length<=3000&&chart.cells.every(c=>Number.isFinite(c.start)&&Number.isFinite(c.end)&&c.start>=0&&c.end>c.start&&(/^[A-G](?:b|#)?m?$/.test(c.chord)||c.chord==='?'));}
function normalized(chord){if(chord==='?')return '?';const m=chord.match(/^([A-G](?:b|#)?)(m?)$/);if(!m||C.PC[m[1]]===undefined)throw Error('請填入大／小和弦，例如 C、Am 或 ?。');return C.KEY_NAMES[C.PC[m[1]]]+m[2];}
// Pitch-class specifications are deliberately separate from the audio-analysis chart,
// which still represents detected major/minor chords only.
const TUNING=[40,45,50,55,59,64];
const QUALITIES={
  '':[0,4,7],m:[0,3,7],maj:[0,4,7],M:[0,4,7],
  '5':[0,7],'6':[0,4,7,9],m6:[0,3,7,9],
  '7':[0,4,7,10],maj7:[0,4,7,11],M7:[0,4,7,11],m7:[0,3,7,10],mmaj7:[0,3,7,11],
  dim:[0,3,6],dim7:[0,3,6,9],m7b5:[0,3,6,10],aug:[0,4,8],
  sus:[0,5,7],sus2:[0,2,7],sus4:[0,5,7],'7sus4':[0,5,7,10],
  add9:[0,4,7,14],madd9:[0,3,7,14],add2:[0,4,7,2],
  '9':[0,4,7,10,14],maj9:[0,4,7,11,14],M9:[0,4,7,11,14],m9:[0,3,7,10,14],
  '11':[0,4,7,10,14,17],m11:[0,3,7,10,14,17],
  '13':[0,4,7,10,14,17,21],maj13:[0,4,7,11,14,17,21],
  '7b5':[0,4,6,10],'7#5':[0,4,8,10],'7b9':[0,4,7,10,13],'7#9':[0,4,7,10,15]
};
const OPEN={
 Cmaj7:[-1,3,2,0,0,0],Dmaj7:[-1,-1,0,2,2,2],Emaj7:[0,2,1,1,0,0],Fmaj7:[-1,-1,3,2,1,0],Gmaj7:[3,2,0,0,0,2],Amaj7:[-1,0,2,1,2,0],
 C7:[-1,3,2,3,-1,3],D7:[-1,-1,0,2,1,2],E7:[0,2,0,1,0,0],F7:[1,-1,1,2,1,-1],G7:[3,2,0,0,0,1],A7:[-1,0,2,0,2,0],B7:[-1,2,1,2,0,2],
 Am7:[-1,0,2,0,1,0],Dm7:[-1,-1,0,2,1,1],Em7:[0,2,0,0,0,0],
 Dsus2:[-1,-1,0,2,3,0],Dsus4:[-1,-1,0,2,3,3],Asus2:[-1,0,2,2,0,0],Asus4:[-1,0,2,2,3,0],
 Cadd9:[-1,3,2,0,3,3],'G/B':[-1,2,0,0,0,3],'D/F#':[2,-1,0,2,3,2],
 'C/E':[0,3,2,0,1,0],'Am/G':[3,0,2,2,1,0]
};
function chordSpec(chord){
 if(typeof chord!=='string')return null;
 const m=chord.replace(/♯/g,'#').replace(/♭/g,'b').match(/^([A-G](?:#|b)?)([^/]*)(?:\/([A-G](?:#|b)?))?$/);
 if(!m||C.PC[m[1]]===undefined||(m[3]&&C.PC[m[3]]===undefined))return null;
 const suffix=m[2].replace(/^M(?=7|9)/,'maj').replace(/\((b[59]|#(?:5|9))\)$/,'$1');
 if(!Object.prototype.hasOwnProperty.call(QUALITIES,suffix))return null;
 const root=C.PC[m[1]],bass=m[3]?C.PC[m[3]]:root,intervals=QUALITIES[suffix];
 return {root,bass,slash:!!m[3],suffix,intervals,tones:[...new Set(intervals.map(i=>C.mod(root+i)).concat(bass))],key:C.KEY_NAMES[root]+suffix+(m[3]?'/'+C.KEY_NAMES[bass]:'')};
}
const fingerCache=new Map();
function generatedFingering(spec){
 // Search short, contiguous, six-string grips. Require every chord tone
 // and the correct lowest pitch; never substitute a different chord.
 let best=null,bestCost=Infinity;const allowed=new Set(spec.tones);
 if(spec.tones.length>6)return null;
 for(let pos=1;pos<=9;pos++){
  const options=TUNING.map(base=>[-1,0,...Array.from({length:4},(_,i)=>pos+i)].filter(f=>f<0||allowed.has(C.mod(base+f))));
  function visit(i,grip){
   if(i<6){for(const f of options[i])visit(i+1,[...grip,f]);return;}
   const sounding=grip.flatMap((f,j)=>f<0?[]:[TUNING[j]+f]),pressed=grip.filter(f=>f>0);
   if(sounding.length<spec.tones.length||sounding.length<2||C.mod(Math.min(...sounding))!==spec.bass)return;
   const pitchClasses=new Set(sounding.map(C.mod));if(!spec.tones.every(t=>pitchClasses.has(t)))return;
   const first=grip.findIndex(f=>f>=0),last=5-[...grip].reverse().findIndex(f=>f>=0),holes=grip.slice(first,last+1).filter(f=>f<0).length;
   if(holes>1)return; // one mute can be playable, but prefer uninterrupted strums
   const min=pressed.length?Math.min(...pressed):0,max=pressed.length?Math.max(...pressed):0;
   if(max-min>3)return;
   // At most four finger presses, or a plausible lowest-fret barre.
   const atMin=pressed.filter(f=>f===min).length;
   const barre=atMin>1&&pressed.length-atMin<=3&&!grip.slice(grip.indexOf(min),grip.lastIndexOf(min)+1).includes(0);
   if(pressed.length>4&&!barre)return;
   const cost=min*.7+(max-min)*1.4+pressed.length*.65+holes*2+(6-sounding.length)*.35+(grip[5]===-1?.2:0)+(pressed.length>4?1:0);
   if(cost<bestCost){best=grip;bestCost=cost;}
  }
  visit(0,[]);
 }
 return best;
}
function fingering(chord){
 const spec=chordSpec(chord);if(!spec)return null;
 const direct=OPEN[spec.key]||FRETS[spec.key];if(direct)return [...direct];
 if(!fingerCache.has(spec.key))fingerCache.set(spec.key,generatedFingering(spec));
 const grip=fingerCache.get(spec.key);return grip?[...grip]:null;
}
// Use the actual guitar voicing where available. Otherwise audition the
// correct chord tones, explicitly without claiming a playable guitar grip.
function audition(chord,capo=0){
 const spec=chordSpec(chord);if(!spec||!Number.isInteger(capo)||capo<0||capo>12)return null;
 const frets=fingering(chord);
 if(frets)return {frets,notes:frets.flatMap((f,i)=>f<0?[]:[TUNING[i]+f+capo]),kind:'guitar'};
 const root=48+spec.root;
 const notes=spec.intervals.map(i=>root+i+capo);
 if(spec.slash&&spec.bass!==spec.root)notes.unshift(36+spec.bass+capo);
 return {frets:null,notes,kind:'tones'};
}
function options(chart,sourceTonic,targetTonic,mode){const names=[...new Set(chart.cells.map(c=>c.chord).filter(c=>c!=='?'))];const candidates=[];for(let capo=0;capo<=7;capo++){const shape=C.mod(targetTonic-capo),delta=shape-sourceTonic;let cost=capo*.35;const chords=names.map(ch=>C.transpose(ch,delta,shape,mode));for(const ch of chords){const f=fingering(ch),n=normalized(ch);cost+=['C','D','E','G','A','Am','Dm','Em'].includes(n)?0:n==='F'||n==='Bm'?1:3; if(f)cost+=Math.max(0,Math.max(...f)-4)*.1;}candidates.push({shape,capo,delta,chords,cost});}return candidates.sort((a,b)=>a.cost-b.cost||a.capo-b.capo);}
function view(chart,sourceTonic,targetTonic,mode){if(!validChart(chart))throw Error('這首歌還沒有可用的和弦辨識結果。');const o=options(chart,sourceTonic,targetTonic,mode)[0];return {...o,cells:chart.cells.map(c=>({...c,chord:c.chord==='?'?'?':C.transpose(c.chord,o.delta,o.shape,mode)}))};}
function time(t){const s=Math.floor(t);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');}
function text(title,chart,v,targetLabel){const lines=['GuitAId 自動聽寫練習譜（非官方原譜）',title,'試唱調性：'+targetLabel,'變調夾：'+(v.capo?v.capo+' 品':'不夾'),'譜面為指法和弦。? 表示待確認／先停刷。','每格跟隨估計拍點；四格排成一列只是方便閱讀，不代表已辨識拍號。','建議慢練：每格向下刷一次，再準備下一個和弦。',''];for(let i=0;i<v.cells.length;i+=4)lines.push(time(v.cells[i].start)+'  | '+v.cells.slice(i,i+4).map(c=>c.chord.padEnd(4)).join(' | ')+' |');return lines.join('\n');}
const api={validChart,normalized,fingering,chordSpec,audition,options,view,time,text};root.ArrangementCore=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
