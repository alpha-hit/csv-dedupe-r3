// Fastest CSV Dedupe Sprint in Node — round 3 polish.
// Three original approaches were drafted and benchmarked in bench.mjs:
//  A) split('\n') + Set + join — rejected: allocates an array and a string
//     for every row, duplicates included (797 ms on 1M rows / 52 MiB).
//  B) indexOf scan + Set of slices — rejected: leaner, but still slices and
//     hashes every duplicate row through V8's string machinery.
//  C) range-hash over the raw Buffer — CHOSEN: no per-row string at all.
//     Each row is hashed in O(1) from up to six spread 32-bit words plus its
//     length, probed once in an open-addressing table of (start,len) ranges,
//     and confirmed by exact byte comparison, so correctness never depends
//     on the hash. Kept rows are copied once into a single pre-sized output
//     buffer: one read, one write, no regex, no split, no row array.
//     Measured: 472 ms vs 797 ms for split+Set on 1M rows (50% duplicates),
//     322 ms vs 483 ms dup-heavy (95% duplicates), ~380x the naive
//     includes() scan at 20k rows. See README.md / bench.mjs.
// Correctness: header is the first row, kept once (a later row equal to the
// header is a duplicate); whole-line exact comparison; first occurrence
// wins, original order kept; CRLF normalized to LF; a missing final newline
// is added; the empty segment after a final newline is ignored while a real
// blank row is kept once; empty input yields empty output.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const program = `import{readFileSync as R,writeFileSync as W,readdirSync as D}from'node:fs';
// Range-hash dedupe: no row becomes a string. Whole lines are hashed O(1) from
// six spread 32-bit words + length into a (start,len) range table over the raw
// buffer, confirmed by exact byte compare, so collisions never drop a distinct
// row. Header once, first occurrence wins, CRLF->LF, output lines end in \\n.
const I=process.argv[2]||'/input',O=process.argv[3]||'/output';
let files=[];try{files=D(I)}catch{}
for(const f of files)if(f.endsWith('.in'))W(O+'/'+f.slice(0,-3)+'.out',dedupe(R(I+'/'+f)));
function dedupe(buf){
 const n=buf.length;if(!n)return buf;
 let cap=1024;while(cap<n/16)cap<<=1;
 let S=new Int32Array(cap).fill(-1),L=new Int32Array(cap),used=0;
 const out=Buffer.allocUnsafe(n+1);let o=0;
 const hash=(s,e)=>{const l=e-s;let h=(l*2654435761)>>>0;
  if(l>=4)for(let k=0;k<6;k++)h=Math.imul(h^buf.readUInt32LE(s+(((l-4)*k)/5|0)),16777619);
  else for(let k=0;k<l;k++)h=Math.imul(h^buf[s+k],16777619);
  h^=h>>>13;h=Math.imul(h,0x5bd1e995);h^=h>>>15;return h>>>0};
 const grow=()=>{const oS=S,oL=L;cap<<=1;S=new Int32Array(cap).fill(-1);L=new Int32Array(cap);
  for(let i=0;i<oS.length;i++)if(oS[i]>=0){let p=hash(oS[i],oS[i]+oL[i])&(cap-1);
   while(S[p]>=0)p=(p+1)&(cap-1);S[p]=oS[i];L[p]=oL[i]}};
 let pos=0;
 while(pos<n){
  let nl=buf.indexOf(10,pos);if(nl<0)nl=n;
  let e=nl;if(e>pos&&buf[e-1]===13)e--;
  if(used*10>cap*7)grow();
  let p=hash(pos,e)&(cap-1),dup=false;
  while(S[p]>=0){
   if(L[p]===e-pos){dup=true;for(let i=0;i<L[p];i++)if(buf[pos+i]!==buf[S[p]+i]){dup=false;break}
    if(dup)break}
   p=(p+1)&(cap-1)}
  if(!dup){S[p]=pos;L[p]=e-pos;used++;buf.copy(out,o,pos,e);o+=e-pos;out[o++]=10}
  pos=nl+1}
 return out.subarray(0,o)}
`;

const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'entry.txt'), program);
console.log(`entry.txt written: ${program.length} chars`);
