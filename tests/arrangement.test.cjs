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
