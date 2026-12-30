import test from 'node:test';
import assert from 'node:assert/strict';
import {dragTime,zoomSpan,ranges,midnight,clock} from '../timeline.js';
import {recordingDate,monthDays} from '../calendar.js';

test('arrastar para a esquerda avança, com precisão de segundos e limites no mesmo dia',()=>{
  const day=midnight('2026-12-30'),start=day+600000;
  assert.equal(clock(dragTime(start,-36,400,3600000,day)),'00:15:24');
  assert.equal(clock(dragTime(start,28,60,60000,day)),'00:09:32');
  assert.equal(clock(dragTime(start,400,400,3600000,day)),'00:00:00');
  assert.equal(clock(dragTime(start,-400,400,86400000,day)),'23:59:59');
  assert.equal(zoomSpan(10),60000);
  assert.equal(zoomSpan(1e9),86400000);
});

test('a régua agrupa trechos contíguos e preserva as lacunas reais',()=>{
  const clips=[{start:40,end:50},{start:5,end:12},{start:10,end:15},{start:15,end:20}];
  assert.deepEqual(ranges(clips),[{start:5,end:20},{start:40,end:50}]);
  assert.equal(clips[0].start,40);
});

test('calendário respeita horário de Brasília, conta, câmera e privacidade',()=>{
  const file={id:'sample',ownedByMe:true,shared:false,appProperties:{
    camera_version:'2',camera_bundle_start:'2026-12-31T02:40:00Z',camera_bundle_end:'2026-12-31T02:50:00Z'
  }};
  assert.equal(recordingDate(file,'sala'),'2026-12-30');
  assert.equal(recordingDate({...file,shared:true},'sala'),undefined);
  assert.equal(recordingDate({...file,ownedByMe:false},'sala'),undefined);
  assert.equal(recordingDate(file,'camera2'),undefined);
  file.appProperties.source_camera='camera2';
  file.appProperties.bundle_camera2=file.appProperties.camera_bundle_start;
  assert.equal(recordingDate(file,'camera2'),'2026-12-30');
  assert.equal(recordingDate(file,'sala'),undefined);
  file.appProperties.camera_bundle_end='inválido';
  assert.equal(recordingDate(file,'camera2'),undefined);
  assert.equal(monthDays('2024-02').dates.at(-1),'2024-02-29');
  assert.equal(monthDays('2026-02').dates.length,28);
  assert.equal(monthDays('2026-12').offset,2);
});
