import {mkvWriter} from './matroska.js?v=250';
const writer=mkvWriter();
self.onmessage=async({data:{blob,from,to,last}})=>{
  try{
    writer.append(new Uint8Array(await blob.arrayBuffer()),from,to);
    self.postMessage(last?writer.result():{ready:true});
  }catch(error){self.postMessage({error:error.message})}
};
