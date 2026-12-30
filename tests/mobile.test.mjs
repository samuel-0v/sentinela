import test from 'node:test';
import assert from 'node:assert/strict';
import {swipeDirection,pictureWindow} from '../mobile.js';

test('a troca de câmera exige um gesto horizontal firme em 1×',()=>{
  assert.equal(swipeDirection(-100,10,390,1),1);
  assert.equal(swipeDirection(140,0,844,1),-1);
  for(const args of [[55,0,275,1],[70,0,400,1],[120,80,390,1],[200,0,390,2]])
    assert.equal(swipeDirection(...args),0);
});

function setup(){
  let source,stops=0,removed=0;
  const messages=[],button={setAttribute(k,v){this[k]=v}};
  const doc={pictureInPictureEnabled:true,body:{append(){}},
    async exitPictureInPicture(){this.pictureInPictureElement=null},
    createElement(){return Object.assign(new EventTarget(),{
      tagName:'VIDEO',setAttribute(){},async play(){},remove(){removed++},
      async requestPictureInPicture(){doc.pictureInPictureElement=this}
    })}
  };
  const player={display:()=>source,active:()=>true};
  const pip=pictureWindow(doc,button,player,msg=>messages.push(msg));
  const display=v=>{source=v;pip.refresh()};
  const canvas=()=>({captureStream:()=>({getTracks:()=>[{stop(){stops++}}]})});
  return {doc,button,player,pip,display,canvas,messages,counts:()=>[stops,removed]};
}

test('PiP nativo usa o próprio vídeo e acompanha o fechamento externo',async()=>{
  const {doc,button,display,counts}=setup();
  assert.ok(button.hidden);
  const video=doc.createElement();
  display(video);
  assert.equal(button.hidden,false);
  await button.onclick();
  assert.equal(doc.pictureInPictureElement,video);
  doc.pictureInPictureElement=null;
  video.dispatchEvent(new Event('leavepictureinpicture'));
  assert.equal(button['aria-pressed'],'false');
  assert.deepEqual(counts(),[0,0]);
});

test('PiP de canvas troca de trecho e encerra cada faixa local uma vez',async()=>{
  const {doc,button,display,canvas,pip,counts}=setup();
  display(canvas());
  await button.onclick();
  const video=doc.pictureInPictureElement;
  assert.ok(video.muted);
  const stream=video.srcObject;
  display(canvas());
  assert.equal(doc.pictureInPictureElement,video);
  assert.notEqual(video.srcObject,stream);
  assert.deepEqual(counts(),[1,0]);
  pip.close();pip.close();
  assert.equal(video.srcObject,null);
  assert.equal(doc.pictureInPictureElement,null);
  assert.deepEqual(counts(),[2,1]);
});

test('PiP lida com pausa, captura bloqueada e permissão negada',async()=>{
  const {doc,button,display,player,canvas,messages,counts}=setup();
  display(canvas());
  player.active=()=>false;
  await button.onclick();
  assert.match(messages.pop(),/Inicie/);
  player.active=()=>true;
  display({captureStream(){throw Error()}});
  await button.onclick();
  assert.match(messages.pop(),/indisponível/);
  const create=doc.createElement;
  doc.createElement=()=>Object.assign(create(),{async requestPictureInPicture(){throw Error()}});
  display(canvas());
  await button.onclick();
  assert.match(messages.pop(),/indisponível/);
  assert.deepEqual(counts(),[1,1]);
});
