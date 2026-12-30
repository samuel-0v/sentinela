import {trimMkv} from './matroska.js?v=240';
self.onmessage=async({data:{blob,from,to}})=>{
  try{
    const input=new Uint8Array(await blob.arrayBuffer());
    self.postMessage(trimMkv(input,from,to));
  }catch(error){self.postMessage({error:error.message})}
};
