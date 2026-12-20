const {test}=require('node:test');
const assert=require('node:assert/strict');
const C=require('../public/coach-core.js');
const A=require('../public/arrangement-core.js');
const tuning=[40,45,50,55,59,64];
const classes=notes=>[...new Set(notes.map(C.mod))].sort((a,b)=>a-b);
test('Fmaj7 uses a playable open grip and exactly F A C E, with capo applied',()=>{
 const example=A.audition('Fmaj7');
 assert.deepEqual(example.frets,[-1,-1,3,2,1,0]);assert.deepEqual(example.notes,[53,57,60,64]);
 assert.deepEqual(A.audition('Fmaj7',2).notes,[55,59,62,66]);assert.equal(example.kind,'guitar');
});
test('popular chords and transpositions preserve the chord tones and slash bass',()=>{
 const chords=['Fmaj7','Cmaj7','Dmaj7','Emaj7','Gmaj7','Amaj7','F7','C7','D7','E7','G7','A7','B7','Am7','Dm7','Em7','Dsus2','Dsus4','Asus2','Asus4','Cadd9','G/B','D/F#','C/E','Am/G','C7(b9)'];
 for(const root of C.KEY_NAMES)for(const suffix of ['maj7','m7','7','sus4','add9','dim','m7b5'])chords.push(root+suffix);
 for(const ch of chords){const spec=A.chordSpec(ch);const v=A.audition(ch,2);assert(v,'No sound for '+ch);
  assert.deepEqual(classes(v.notes),classes(spec.tones.map(n=>n+2)),ch+' pitch classes');
  if(spec.slash)assert.equal(C.mod(Math.min(...v.notes)),C.mod(spec.bass+2),ch+' bass');
  if(v.frets){assert.equal(v.frets.length,6);assert.deepEqual(v.notes,v.frets.flatMap((f,i)=>f<0?[]:[tuning[i]+f+2]));}
 }
});
test('when a guitar grip is unavailable play chord tones only; unknown symbols stay unknown',()=>{
 const v=A.audition('C13');assert.equal(v.kind,'tones');assert.equal(v.frets,null);assert.equal(v.notes.length,7);
 assert.equal(A.audition('NotAChord'),null);assert.equal(A.audition('Cmaj11whatever'),null);
 assert.equal(A.audition('Fmaj7',13),null);assert.equal(A.fingering('?'),null);
 assert.deepEqual(A.fingering('C'),[-1,3,2,0,1,0]);
});

const S=require('../public/score-core.js');
const Scan=require('../public/scan-core.js');
test('every supported chord quality, all 12 pitch classes and capo 0–12 produce exactly its chord tones',()=>{
 let grips=0,tonesOnly=0,cases=0;
 for(const root of C.KEY_NAMES)for(const suffix of Object.keys(C.CHORD_FORMULAS)){
   const chord=root+suffix,spec=C.parseChord(chord);assert(S.valid(chord),chord+' must parse');
   const base=A.audition(chord);assert(base,chord+' must have audition');
   if(base.frets)grips++;else tonesOnly++;
   for(let capo=0;capo<=12;capo++){
     const v=A.audition(chord,capo);
     assert.deepEqual(v.notes,base.notes.map(n=>n+capo),chord+' capo '+capo);
     assert.deepEqual(classes(v.notes),classes(spec.tones.map(n=>n+capo)),chord+' notes');
     assert.equal(C.mod(Math.min(...v.notes)),C.mod(spec.bass+capo),chord+' bass');
     if(v.frets){assert.equal(v.frets.length,6);const pressed=v.frets.filter(f=>f>0);if(pressed.length)assert(Math.max(...pressed)-Math.min(...pressed)<=3,chord+' guitar diagram span');}
     cases++;
   }
   for(let delta=0;delta<12;delta++)for(const mode of ['major','minor']){
     const shifted=C.transpose(chord,delta,delta,mode),parsed=C.parseChord(shifted);
     assert(parsed,shifted);assert.equal(parsed.suffix,spec.suffix);
     assert.deepEqual(classes(parsed.tones),classes(spec.tones.map(n=>n+delta)),shifted+' preserves formula');
   }
 }
 console.log('Chord matrix:',grips+tonesOnly,'chords;',grips,'grips;',tonesOnly,'tone-only;',cases,'capo cases');
 assert.equal(grips+tonesOnly,C.KEY_NAMES.length*Object.keys(C.CHORD_FORMULAS).length);
});
test('all slash basses and representative chord qualities transpose and play the correct lowest pitch',()=>{
 for(const type of ['','m','7','maj7','m7','sus4','add9','m7b5','13']){
   for(const root of C.KEY_NAMES)for(const bass of C.KEY_NAMES){
     const name=root+type+'/'+bass,original=C.parseChord(name);assert(original);
     const shifted=C.transpose(name,5,5),v=A.audition(shifted,2);
     assert(v,name+' not covered');
     assert.equal(C.mod(Math.min(...v.notes)),C.mod(original.bass+7),name+' bass');
     assert.deepEqual(classes(v.notes),classes(original.tones.map(n=>n+7)),name+' tone set');
   }
 }
});
test('common score aliases and parenthesized alterations use one parser through scan, rewrite and audio',()=>{
 const expected={
  Fmaj7:[0,4,7,11], 'FΔ7':[0,4,7,11], 'F△':[0,4,7,11], FM7:[0,4,7,11],
  'C#ø7':[0,3,6,10], 'C♯m7(♭5)':[0,3,6,10], 'B°7':[0,3,6,9],
  'D-7':[0,3,7,10], 'A+':[0,4,8], 'G7(b9,b13)':[0,4,7,10,13,20],
  'C6/9':[0,4,7,9,14], 'C6/9/E':[0,4,7,9,14], 'Bbmaj11':[0,4,7,11,14,17],
  'EmM7':[0,3,7,11], 'Gsus':[0,5,7], 'E7(♯11)':[0,4,7,10,18]
 };
 for(const [ch,formula]of Object.entries(expected)){assert.deepEqual(C.parseChord(ch).intervals,formula,ch);}
 const line=Object.keys(expected).join(' '),parsed=S.parse('Key: C\n'+line);
 assert.equal(parsed.tokens.length,Object.keys(expected).length);assert.deepEqual(parsed.warnings,[]);
 const scanned=Scan.extract('Key: C\n'+line);assert.equal(scanned.chords.length,Object.keys(expected).length);
 const rewritten=S.parse(S.rewrite(parsed,2,2,'major',0));
 assert.equal(rewritten.tokens.length,parsed.tokens.length);assert.deepEqual(rewritten.warnings,[]);
 rewritten.tokens.forEach((t,i)=>assert.deepEqual(classes(A.audition(t.chord).notes),classes(C.parseChord(parsed.tokens[i].chord).tones.map(n=>n+2))));
 assert.equal(S.parse('C G7\n[Chorus]\nAm F').warnings.length,0);
});
test('unsupported and malformed chords cannot silently pass into a partly shifted score',()=>{
 for(const ch of ['C99','F7alt','Cm123','G7(b9','Cfoo','C7(b9,)']){assert.equal(S.valid(ch),false,ch);assert.equal(A.audition(ch),null);assert.throws(()=>C.transpose(ch,2));}
 for(const text of ['C G7\nC99 D99','Fmaj7 [G7alt]','C G7(b9','C D99 E99 F99']){let failed=false;try{assert(S.parse(text).warnings.length>0,text);}catch(e){if(e.name==='AssertionError')throw e;failed=true;}if(failed)assert.throws(()=>S.parse(text));}
 assert.throws(()=>S.parse('C99 D99'));assert.throws(()=>S.parse('[G7alt]'));
 assert.equal(C.parseChords(Array(40).fill('Cmaj7').join(' ')).length,40);
});
