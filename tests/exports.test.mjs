import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync,execFileSync} from 'node:child_process';
import {planCut} from '../exports.js';
import {trimMkv,mkvWriter} from '../matroska.js';

test('lacuna no mesmo MKV usa os deslocamentos da mídia e desconta o tempo ausente',()=>{
  const file={size:18000,clips:[{start:1000,end:61000,offset:0},{start:61000,end:121000,offset:60},{start:140000,end:200000,offset:120}]};
  const plan=planCut([file],31000,150000);
  assert.deepEqual(plan.parts[0].ranges,[{from:30000,to:130000,begin:31000,end:150000}]);
  assert.deepEqual(plan.warnings,[{kind:'gap',at:121000,until:140000}]);
  assert.equal(plan.duration,100000);
  assert.throws(()=>planCut([file],130000,135000),/missing/);
});

test('recusa MKV truncado, elementos inválidos e intervalo invertido',()=>{
  for(const input of [[],[0],[0x1a,0x45,0xdf,0xa3,0x90],[0xab,0xff]]){
    assert.throws(()=>trimMkv(new Uint8Array(input),100,300),/format/);
  }
  assert.throws(()=>trimMkv(new Uint8Array(),300,100),/range/);
});

const available=['ffmpeg','ffprobe'].every(command=>{
  const result=spawnSync(command,['-version']);
  return !result.error&&result.status===0;
});
test('recorte MKV mantém áudio, vídeo e bytes originais, com início em quadro-chave',{skip:!available},async()=>{
  const source=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=96x64:rate=10:duration=6',
    '-f','lavfi','-i','anullsrc=r=16000:cl=mono:d=6','-c:v','mpeg4','-g','10','-c:a','aac','-f','matroska','pipe:1']);
  const before=Buffer.from(source);
  const {start,blob}=trimMkv(source,2500,4700);
  assert.deepEqual(source,before);
  assert.ok(start>=1900&&start<=2500);
  const input=Buffer.from(await blob.arrayBuffer());
  const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name:format=duration','-of','json','pipe:0'],{input}));
  assert.deepEqual(probe.streams.map(s=>s.codec_name),['mpeg4','aac']);
  assert.equal(Number(probe.format.duration),(4700-start)/1000);
  execFileSync('ffmpeg',['-v','error','-xerror','-i','pipe:0','-f','null','-'],{input});
});

const block=(start,duration=600000)=>({size:10000000,clips:[{start,end:start+duration,offset:0}]});
test('planeja três blocos da mesma câmera e estima os bytes antes de baixar',()=>{
  const files=[0,600000,1200000,1800000].map(t=>block(t));
  const plan=planCut(files,510000,1440000);
  assert.deepEqual(plan.parts.map(({ranges:[{from,to}]})=>({from,to})),[
    {from:510000,to:600000},{from:0,to:600000},{from:0,to:240000}
  ]);
  assert.equal(plan.total,30000000);
  assert.equal(plan.estimate,15500000);
  assert.equal(planCut(files,600000,1200000).parts.length,1);
  assert.equal(planCut(files,510000,2310000).parts.length,4);
  assert.throws(()=>planCut(files,510000,2310001),/limit/);
});

test('sinaliza lacunas nas extremidades e entre blocos, tolerando até 2 s',()=>{
  const plan=planCut([block(10000),block(620000)],0,1240000);
  assert.equal(plan.duration,1200000);
  assert.deepEqual(plan.warnings.map(w=>w.at),[0,610000,1220000]);
  for(const delta of [-2001,-2000,2000,2001]){
    const p=planCut([block(0),block(600000+delta)],550000,650000);
    assert.equal(p.warnings.length,Number(Math.abs(delta)>2000));
    assert.equal(p.duration,100000-Math.max(0,delta));
    assert.equal(p.parts[1].ranges[0].from,Math.max(0,-delta));
  }
});

test('sobreposição interna não repete imagens e um bloco duplicado não é baixado',()=>{
  const file={size:20000,clips:[{start:0,end:60000,offset:0},{start:55000,end:115000,offset:60}]};
  const plan=planCut([file,block(0,115000)],10000,110000);
  assert.equal(plan.parts.length,1);
  assert.equal(plan.duration,100000);
  assert.deepEqual(plan.parts[0].ranges.map(r=>r.from),[10000,65000]);
  assert.equal(plan.warnings[0].kind,'overlap');
});

test('recusa blocos demais e tamanhos desconhecidos',()=>{
  assert.throws(()=>planCut([0,1,2,3,4].map(n=>block(n*60000,60000)),0,300000),/limit/);
  assert.throws(()=>planCut([{...block(0),size:NaN}],0,2000),/size/);
  assert.throws(()=>planCut([block(0)],2000,1000),/range/);
});

test('une MKVs independentes, preserva o índice e rejeita mudança de resolução',{skip:!available},async()=>{
  const sample=width=>execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size='+width+'x64:rate=10:duration=4',
    '-c:v','mpeg4','-g','10','-f','matroska','pipe:1']);
  const writer=mkvWriter();
  writer.append(sample(96),1500,4000);
  writer.append(sample(96),0,4000);
  assert.equal(writer.append(sample(96),550,3000),1000);
  const {start,blob}=writer.result();
  assert.equal(start,1000);
  const input=Buffer.from(await blob.arrayBuffer());
  const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','packet=pts:format=duration','-of','json','pipe:0'],{input}));
  assert.equal(Number(probe.format.duration),9);
  assert.deepEqual(probe.packets.map(p=>p.pts),Array.from({length:90},(_,i)=>i*100));
  execFileSync('ffmpeg',['-v','error','-xerror','-i','pipe:0','-f','null','-'],{input});
  assert.throws(()=>writer.append(sample(128),0,4000),/incompatible/);
});
