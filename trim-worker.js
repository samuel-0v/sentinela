import {mkvWriter} from './matroska.js?v=251';
const writer=mkvWriter();
let start,end,skipped=false;
self.onmessage=async({data:{blob,ranges,last}})=>{
  try{
    const input=new Uint8Array(await blob.arrayBuffer());
    for(const range of ranges){
      try{
        const key=writer.append(input,range.from,range.to);
        start??=range.begin+key-range.from;
        end=range.end;
      }catch(error){
        // A short remainder after removing an overlap may have no usable keyframe.
        if(error.message!=='empty')throw error;
        skipped=true;
      }
    }
    if(last&&start==null)throw Error('empty');
    self.postMessage(last?{...writer.result(),start,end,skipped}:{ready:true});
  }catch(error){self.postMessage({error:error.message})}
};
