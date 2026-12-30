// Keep the screen awake only while the private player is actually running.
export function screenAwake(doc,api){
  let wanted=false,lock,pending=false;
  async function sync(){
    if(!wanted||doc.hidden){
      const old=lock;
      lock=null;
      if(old)await old.release().catch(()=>{});
      return;
    }
    if(!api||pending||lock)return;
    pending=true;
    try{
      const acquired=await api.request('screen');
      if(!wanted||doc.hidden){await acquired.release();return}
      lock=acquired;
      acquired.addEventListener('release',()=>{if(lock===acquired)lock=null},{once:true});
    }catch{/* Permission, low battery and browser policy can prevent a lock. */}
    finally{pending=false}
  }
  doc.addEventListener('visibilitychange',sync);
  return active=>{if(active!==wanted){wanted=active;return sync()}};
}

// Never cross a gap, and prepare at most one neighbour per playback position.
export function neighbour(files,file,seconds,duration,rate,connection){
  if(connection?.saveData||['slow-2g','2g'].includes(connection?.effectiveType))return;
  const i=files.indexOf(file);
  if(i<0)return;
  const ahead=duration-seconds<=Math.min(48,15*Math.max(1,rate));
  if(!ahead&&seconds>12)return;
  const other=files[i+(ahead?1:-1)];
  if(!other?.size||other.size<2)return;
  const [a,b]=ahead?[file,other]:[other,file];
  if(Math.abs(b.clips[0].start-a.clips.at(-1).end)>2500)return;
  return {file:other,ahead};
}

// Progress refers to bytes actually received, not an estimated time.
export async function receive(response,total,report){
  if(!response.body?.getReader)return response.blob();
  const reader=response.body.getReader(),parts=[];
  let bytes=0;
  try{
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      parts.push(value);
      bytes+=value.byteLength;
      report(bytes,total);
    }
  }finally{reader.releaseLock()}
  return new Blob(parts);
}
