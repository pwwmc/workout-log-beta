/* Library checks: node tools/check-library.js .  (every sample-plan exercise is in the library; pattern coverage per equipment setting; patterns with no low-stress option per joint) */
const fs=require('fs'), dir=process.argv[2];
eval(fs.readFileSync(dir+'/library.js','utf8')+";global.L=LIBRARY;global.S=librarySwaps;");
eval(fs.readFileSync(dir+'/plan-sample.js','utf8')+";global.P=SAMPLE_PLAN");
console.log("count",L.length, "unique ids", new Set(L.map(e=>e.id)).size);
var names=new Set(L.map(e=>e.n)); var miss=[];P.SESSIONS.forEach(s=>s.ex.forEach(e=>{if(!names.has(e.n))miss.push(e.n)}));console.log("sample names missing:",miss);
var pats=[...new Set(L.map(e=>e.pattern))];["gym","db","bw"].forEach(st=>{var gaps=pats.filter(p=>!L.some(e=>e.pattern===p&&e.sets.includes(st)));console.log(st,"pattern gaps:",gaps)});
["gym","db","bw"].forEach(st=>["shoulder","knee","back"].forEach(j=>{var g=pats.filter(p=>L.some(e=>e.pattern===p&&e.sets.includes(st))&&!L.some(e=>e.pattern===p&&e.sets.includes(st)&&e.stress[j]===1));if(g.length)console.log(st,j,"no low-stress option:",g.join('; '))}));
console.log("bench press, shoulder, gym ->",S("HP-05","shoulder","gym").map(e=>e.n).join(', '));
