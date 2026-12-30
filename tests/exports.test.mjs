import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync,execFileSync} from 'node:child_process';
import {interval} from '../exports.js';
import {trimMkv} from '../matroska.js';

test('converte horário de Brasília em posições do bloco, sem atravessar lacunas',()=>{
  const file={clips:[{start:1000,end:61000,offset:0},{start:61000,end:121000,offset:60},{start:140000,end:200000,offset:120}]};
  assert.deepEqual(interval(file,31000,91000),{from:30000,to:90000});
  assert.deepEqual(interval(file,141000,200000),{from:121000,to:180000});
  assert.throws(()=>interval(file,61000,150000),/gap/);
  for(const [a,b] of [[0,3000],[1200,1200],[2000,1000],[130000,140000],[150000,201000]])
    assert.throws(()=>interval(file,a,b),/range/);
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
