(function(root){
'use strict';
const KEY_NAMES=['C','Db','D','Eb','E','F','F#','G','Ab','A','Bb','B'];
const MINOR_KEY_NAMES=['C','C#','D','Eb','E','F','F#','G','G#','A','Bb','B'];
const NOTE_NAMES=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
const PC={C:0,'B#':0,'C#':1,Db:1,D:2,'D#':3,Eb:3,E:4,Fb:4,F:5,'E#':5,'F#':6,Gb:6,G:7,'G#':8,Ab:8,A:9,'A#':10,Bb:10,B:11,Cb:11};
const mod=n=>(n%12+12)%12;
function note(midi){return NOTE_NAMES[mod(midi)]+(Math.floor(midi/12)-1);}
function hz(midi){return 440*Math.pow(2,(midi-69)/12);}
function median(list){if(!list.length)return null;const a=[...list].sort((a,b)=>a-b),m=Math.floor(a.length/2);return a.length%2?a[m]:(a[m-1]+a[m])/2;}
function scoreTrial(frequencies,targetMidi,seconds){const cents=frequencies.filter(f=>Number.isFinite(f)&&f>0).map(f=>1200*Math.log2(f/hz(targetMidi)));if(cents.length<8||seconds<1)return {status:'insufficient',validSeconds:seconds,targetMidi};const bias=median(cents),error=median(cents.map(Math.abs)),hitRate=cents.filter(c=>Math.abs(c)<=50).length/cents.length;return {status:'scored',targetMidi,validSeconds:seconds,error,bias,hitRate,spread:median(cents.map(c=>Math.abs(c-bias))),samples:cents.length};}
function trialSummary(trials){const scores=trials.filter(t=>t.status==='scored');if(scores.length<3)return '完成低、中、高三個參考音後，再比較這次在哪一段唱得較穩。';const best=[...scores].sort((a,b)=>a.error-b.error)[0];const label={low:'低',mid:'中',high:'高'}[best.band]||'';if(scores.every(t=>t.error>100))return '三個音都與參考音有明顯差距。請先確認是否唱到同一個八度，再慢速模唱；目前先不推論最穩音區。';if(Math.max(...scores.map(t=>t.error))-Math.min(...scores.map(t=>t.error))<15)return '這次三個參考音的誤差接近，沒有明顯較穩的音區。持續練習後再測一次。';return '這次'+label+'音參考（'+note(best.targetMidi)+'）的誤差較小。先練旋律集中在附近的片段，再慢慢延伸；這是本次結果，不是固定的聲音分類。';}
function spellScale(tonic,mode='major'){const root=typeof tonic==='number'?(mode==='minor'?MINOR_KEY_NAMES:KEY_NAMES)[mod(tonic)]:tonic;if(PC[root]===undefined)throw Error('無法辨識調性');const letters=['C','D','E','F','G','A','B'],base={C:0,D:2,E:4,F:5,G:7,A:9,B:11},start=letters.indexOf(root[0]),interval=mode==='minor'?[0,2,3,5,7,8,10]:[0,2,4,5,7,9,11];return interval.map((d,i)=>{const l=letters[(start+i)%7],target=mod(PC[root]+d);let delta=mod(target-base[l]);if(delta>6)delta-=12;return l+(delta>0?'#'.repeat(delta):'b'.repeat(-delta));});}
// One shared grammar for pasted charts, OCR, transposition, audio and diagrams.
// Canonical names are exported so every accepted symbol has a defined formula.
const CHORD_FORMULAS=Object.freeze(Object.fromEntries(Object.entries({
 '':[0,4,7],m:[0,3,7],'5':[0,7],dim:[0,3,6],aug:[0,4,8],
 sus2:[0,2,7],sus4:[0,5,7],
 '6':[0,4,7,9],m6:[0,3,7,9],'6add9':[0,4,7,9,14],m6add9:[0,3,7,9,14],
 '7':[0,4,7,10],maj7:[0,4,7,11],m7:[0,3,7,10],mmaj7:[0,3,7,11],
 dim7:[0,3,6,9],m7b5:[0,3,6,10],aug7:[0,4,8,10],augmaj7:[0,4,8,11],
 '7sus2':[0,2,7,10],'7sus4':[0,5,7,10],maj7sus4:[0,5,7,11],
 add2:[0,2,4,7],add9:[0,4,7,14],madd9:[0,3,7,14],add4:[0,4,5,7],add11:[0,4,7,17],madd11:[0,3,7,17],
 '9':[0,4,7,10,14],maj9:[0,4,7,11,14],m9:[0,3,7,10,14],mmaj9:[0,3,7,11,14],'9sus4':[0,5,7,10,14],
 '11':[0,4,7,10,14,17],maj11:[0,4,7,11,14,17],m11:[0,3,7,10,14,17],
 '13':[0,4,7,10,14,17,21],maj13:[0,4,7,11,14,17,21],m13:[0,3,7,10,14,17,21],'13sus4':[0,5,7,10,14,21],
 '7b5':[0,4,6,10],'7#5':[0,4,8,10],'7b9':[0,4,7,10,13],'7#9':[0,4,7,10,15],'7#11':[0,4,7,10,18],'7b13':[0,4,7,10,20],
 maj7b5:[0,4,6,11],'maj7#5':[0,4,8,11],'maj7#11':[0,4,7,11,18],'maj9#11':[0,4,7,11,14,18],
 '9b5':[0,4,6,10,14],'9#5':[0,4,8,10,14],'7b9#5':[0,4,8,10,13],'7#5b9':[0,4,8,10,13],
 '7#9#5':[0,4,8,10,15],'7#5#9':[0,4,8,10,15],'7b9b5':[0,4,6,10,13],'7b5b9':[0,4,6,10,13],
 '7b9#11':[0,4,7,10,13,18],'7b9b13':[0,4,7,10,13,20],
 '7#9b13':[0,4,7,10,15,20]
}).map(([name,notes])=>[name,Object.freeze(notes)])));
const CHORD_ALIASES=Object.freeze({
 maj:'',M:'',min:'m','-':'m','+':'aug','°':'dim','°7':'dim7','o':'dim','o7':'dim7','ø':'m7b5','ø7':'m7b5',
 'Δ':'maj7','Δ7':'maj7','△':'maj7','△7':'maj7','Δ9':'maj9','△9':'maj9','Δ11':'maj11','Δ13':'maj13',
 M7:'maj7',M9:'maj9',M11:'maj11',M13:'maj13',min7:'m7',min6:'m6',min9:'m9',min11:'m11',min13:'m13','-7':'m7','-6':'m6','-9':'m9',
 'mM7':'mmaj7','mMaj7':'mmaj7','mM9':'mmaj9',minmaj7:'mmaj7','m7-5':'m7b5',sus:'sus4','7sus':'7sus4','9sus':'9sus4','13sus':'13sus4','6/9':'6add9','m6/9':'m6add9',
 '+7':'aug7','7+':'7#5','7-5':'7b5','7+5':'7#5','maj7+5':'maj7#5'
});
function parseChord(chord){
 if(typeof chord!=='string')return null;
 const clean=chord.trim().replace(/♯/g,'#').replace(/♭/g,'b').replace(/−/g,'-');
 const m=clean.match(/^([A-G](?:#|b)?)(.*?)(?:\/([A-G](?:#|b)?))?$/);
 if(!m||PC[m[1]]===undefined||(m[3]&&PC[m[3]]===undefined))return null;
 // The only accepted slash in a suffix is explicit 6/9. Parentheses may enclose
 // an alteration or comma-separated alterations, not arbitrary text.
 let suffix=m[2];
 if(suffix.includes('(')||suffix.includes(')')){
   if(!/^[a-zA-Z0-9]*\((?:[#b][0-9]+)(?:,[#b][0-9]+)*\)$/.test(suffix))return null;
   suffix=suffix.replace(/[(),]/g,'');
 }
 suffix=Object.prototype.hasOwnProperty.call(CHORD_ALIASES,suffix)?CHORD_ALIASES[suffix]:suffix;
 if(!Object.prototype.hasOwnProperty.call(CHORD_FORMULAS,suffix))return null;
 const root=PC[m[1]],bass=m[3]?PC[m[3]]:root,intervals=CHORD_FORMULAS[suffix];
 const quality=intervals.includes(3)&&intervals.includes(6)?'dim':intervals.includes(3)?'minor':intervals.includes(4)?'major':'other';
 return {root,bass,slash:!!m[3],suffix,intervals,quality,tones:[...new Set(intervals.map(i=>mod(root+i)).concat(bass))],key:KEY_NAMES[root]+suffix+(m[3]?'/'+KEY_NAMES[bass]:'')};
}
function transpose(chord,delta,targetTonic=0,mode='major'){
 const spec=parseChord(chord);if(!spec)throw Error('無法辨識和弦「'+chord+'」。請檢查符號，例如 C、Am7、Fmaj7、G/B。');
 const scale=spellScale(targetTonic,mode);const nn=pc=>scale.find(n=>PC[n]===mod(pc))||KEY_NAMES[mod(pc)];
 return nn(spec.root+delta)+spec.suffix+(spec.slash?'/'+nn(spec.bass+delta):'');
}
// Split at separators outside parentheses, so e.g. G7(b9,b13) survives.
function chordTokens(text){
 const result=[];let from=-1,depth=0;
 for(let i=0;i<=text.length;i++){
  const ch=text[i],split=i===text.length||(!depth&&/[\s,，|:]/.test(ch));
  if(split){if(from>=0){const piece=[text.slice(from,i)];piece.index=from;result.push(piece);from=-1;}continue;}
  if(from<0)from=i;if(ch==='(')depth++;else if(ch===')')depth=Math.max(0,depth-1);
 }
 return result;
}
function parseChords(input){const list=chordTokens(input.trim()).map(m=>m[0]);if(!list.length||list.length>400)throw Error('請輸入 1 至 400 個和弦，以空白分隔。');list.forEach(x=>transpose(x,0));return list;}
function recommend(song,profile,trials=[]){if(!profile?.confirmed)throw Error('請先確認這次唱起來舒服的範圍。');if(song.low>song.high)throw Error('歌曲最低音不能高於最高音。');if(profile.low>profile.high)throw Error('舒服範圍的最低音不能高於最高音。');const candidates=[];const scored=trials.filter(t=>t.status==='scored');const better=scored.length>=3&&scored.some(t=>t.error<=50)?[...scored].sort((a,b)=>a.error-b.error)[0]:null;
 for(let shift=-12;shift<=12;shift++){const low=song.low+shift,high=song.high+shift;if(low<profile.low||high>profile.high)continue;const margin=Math.min(low-profile.low,profile.high-high),mid=(low+high)/2,center=(profile.low+profile.high)/2;let score=Math.abs(mid-center)*.7-margin*.3+Math.abs(shift)*.035;if(better)score+=Math.abs(mid-better.targetMidi)*.22;candidates.push({shift,low,high,tonic:mod(song.tonic+shift),mode:song.mode,score,margin});}candidates.sort((a,b)=>a.score-b.score||Math.abs(a.shift)-Math.abs(b.shift));return candidates.slice(0,3);}
function accompaniment(song,target){const shapeTonics=song.mode==='minor'?[9,4,2]:[0,7,2,9,4];const original=song.chords.trim()?parseChords(song.chords):[];const options=shapeTonics.map((shape,index)=>{const capo=mod(target.tonic-shape),chords=original.map(c=>transpose(c,shape-song.tonic,shape,song.mode));const difficult=chords.filter(c=>/^(?:F(?:$|m|#)|B(?:$|m|b)|C#m|G#m)/.test(c)).length;return {shape,capo,chords,difficult,score:capo*.65+difficult*2+index*.15};}).filter(o=>o.capo<=7).sort((a,b)=>a.score-b.score);return options.slice(0,3);}
function lesson(song,target){if(song.mode!=='major')return null;const source=spellScale(song.tonic),dest=spellScale(target.tonic),suffix=['','m','m','','','m','dim'];const roots=[0,5,3,4];return roots.map(degree=>({degree,source:source[degree]+suffix[degree],answer:dest[degree]+suffix[degree],options:[dest[degree]+suffix[degree],dest[(degree+1)%7]+suffix[degree],source[degree]+suffix[degree]].filter((x,i,a)=>a.indexOf(x)===i)}));}
const api={KEY_NAMES,MINOR_KEY_NAMES,NOTE_NAMES,PC,mod,note,hz,median,scoreTrial,trialSummary,spellScale,transpose,parseChord,parseChords,chordTokens,CHORD_FORMULAS,CHORD_ALIASES,recommend,accompaniment,lesson};root.CoachCore=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
