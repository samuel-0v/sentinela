// Lossless remux for the recorder's FFmpeg Matroska files. Keep codec headers
// and SimpleBlock payloads, rebuild timestamps, duration and the seek index.
const invalid=()=>{throw Error('format')};
function vint(data,pos,id=false){
  const first=data[pos];
  if(!first)invalid();
  const length=Math.clz32(first)-23;
  if(pos+length>data.length||length>(id?4:8))invalid();
  let value=id?first:first&((128>>>(length-1))-1);
  let unknown=!id&&value===(256>>>length)-1;
  for(let i=1;i<length;i++){
    value=value*256+data[pos+i];
    unknown=unknown&&data[pos+i]===255;
  }
  return {length,value:unknown?Infinity:value};
}
function* children(data){
  for(let pos=0;pos<data.length;){
    const id=vint(data,pos,true),size=vint(data,pos+id.length);
    const start=pos+id.length+size.length;
    const end=size.value===Infinity&&id.value===0x18538067?data.length:start+size.value;
    if(end>data.length)invalid();
    yield {id:id.value,data:data.subarray(start,end),raw:data.subarray(pos,end)};
    pos=end;
  }
}
function number(data){
  if(!data.length||data.length>6)invalid();
  return data.reduce((n,b)=>n*256+b,0);
}
function bytes(n,length=1){
  while(n>=256**length)length++;
  const result=new Uint8Array(length);
  for(let i=length-1;i>=0;i--){result[i]=n%256;n=Math.floor(n/256)}
  return result;
}
function encodedSize(size){
  let length=1;
  while(size>=2**(7*length)-1)length++;
  return bytes(2**(7*length)+size,length);
}
function element(id,...parts){
  const body=new Blob(parts);
  return new Blob([bytes(id),encodedSize(body.size),body]);
}
const uint=(id,n)=>element(id,bytes(n));
function videoTrack(tracks){
  let video;
  for(const entry of children(tracks)){
    if(entry.id!==0xae)continue;
    let type,track;
    for(const field of children(entry.data)){
      if(field.id===0x83)type=number(field.data);
      if(field.id===0xd7)track=number(field.data);
    }
    if(type===1){if(video)invalid();video=track}
    else if(type!==2)invalid();
  }
  return video||invalid();
}
function* blocks(segment){
  for(const cluster of children(segment)){
    if(cluster.id!==0x1f43b675)continue;
    let base;
    for(const {id,data} of children(cluster.data)){
      if(id===0xa0)invalid();
      if(id===0xe7)base=number(data);
      if(id!==0xa3)continue;
      const {length,value:track}=vint(data,0);
      if(data.length<=length+3||base==null||!Number.isFinite(track))invalid();
      const time=base+new DataView(data.buffer,data.byteOffset).getInt16(length);
      yield {track,time,key:!!(data[length+2]&128),data,length};
    }
  }
}
function readPart(input,from,to,continuation){
  if(!Number.isFinite(from)||!Number.isFinite(to)||from<0||from>=to)throw Error('range');
  let header,segment,tracks,scale=1000000;
  for(const part of children(input)){
    if(part.id===0x1a45dfa3)header=part.raw;
    if(part.id===0x18538067)segment=part.data;
  }
  if(!segment||!header)invalid();
  for(const part of children(segment)){
    if(part.id===0x1654ae6b)tracks=part.data;
    if(part.id===0x1549a966)for(const f of children(part.data)){
      if(f.id===0x2ad7b1)scale=number(f.data);
    }
  }
  if(!tracks||scale!==1000000)invalid();
  const video=videoTrack(tracks);
  let start,frames=[],videoEnded=false;
  for(const block of blocks(segment)){
    // In decode order a reference frame can precede earlier B-frames.
    // Once that reference falls outside the cut, omit its dependants too.
    if(block.track===video){
      if(block.time>=to)videoEnded=true;
      if(videoEnded)continue;
    }
    if(block.time>=to)continue;
    // Only the first cut can rewind. Later joins must never replay an
    // already exported instant, even if the overlap ends between keyframes.
    if(continuation&&block.time<from)continue;
    if(block.track===video&&block.key&&(start==null||block.time<=from)){
      start=block.time;frames=[];
    }
    if(start!=null&&block.time>=start)frames.push(block);
  }
  if(!frames.length||start<0||!frames.some(b=>b.track===video&&b.time>=from))throw Error('empty');
  return {start,header,tracks,video,frames};
}

// Track UIDs, names and language may differ across independent FFmpeg runs.
// The decoder configuration, track numbers and audio/video parameters must match.
function configuration(tracks){
  const result=[];
  for(const entry of children(tracks)){
    if(entry.id!==0xae)continue;
    for(const field of children(entry.data)){
      if([0xd7,0x83,0x86,0x63a2,0xe0,0xe1,0x56aa,0x56bb,0x6d80].includes(field.id))
        result.push(field.raw.slice());
    }
  }
  return result;
}
function info(duration){
  const value=new Uint8Array(8);
  new DataView(value.buffer).setFloat64(0,duration);
  const app=new TextEncoder().encode('Sentinela Web');
  return element(0x1549a966,uint(0x2ad7b1,1000000),element(0x4489,value),element(0x4d80,app),element(0x5741,app));
}

// Only the current input buffer and finished clusters survive during an append.
// Blob copies the bytes, so the next call can release the previous input.
export function mkvWriter(){
  let header,config,pos,first,duration=0;
  const parts=[],cues=[];
  function append(input,from,to){
    const part=readPart(input,from,to,!!header);
    const next=configuration(part.tracks);
    if(!header){
      header=new Blob([part.header]);config=next;first=part.start;
      parts.push(element(0x1654ae6b,part.tracks));
      pos=info(0).size+parts[0].size;
    }else{
      if(config.length!==next.length||config.some((field,i)=>
        field.length!==next[i].length||field.some((v,j)=>v!==next[i][j])))throw Error('incompatible');
    }
    let base,group=[],lengthSum=0;
    function finish(){
      if(!group.length)return;
      // Pack a cluster in one pass instead of allocating a Blob for every
      // audio packet and video frame on a phone.
      const payload=new Uint8Array(lengthSum),view=new DataView(payload.buffer);
      let at=0;
      for(const {data,length,size,relative} of group){
        payload[at++]=0xa3;
        payload.set(size,at);at+=size.length;
        payload.set(data,at);view.setInt16(at+length,relative);at+=data.length;
      }
      lengthSum=0;
      const cluster=element(0x1f43b675,uint(0xe7,base),payload);
      parts.push(cluster);pos+=cluster.size;group=[];
    }
    for(const {track,time,key,data,length} of part.frames){
      const t=duration+time-part.start;
      if(track===part.video&&key){
        finish();base=t;
        cues.push(element(0xbb,uint(0xb3,t),element(0xb7,uint(0xf7,track),uint(0xf1,pos))));
      }
      if(t-base>32767||t-base< -32768){finish();base=t}
      const size=encodedSize(data.length);
      lengthSum+=1+size.length+data.length;
      group.push({data,length,size,relative:t-base});
    }
    finish();duration+=to-part.start;
    return part.start;
  }
  function result(){
    if(!header)throw Error('empty');
    const segment=element(0x18538067,info(duration),...parts,element(0x1c53bb6b,...cues));
    return {start:first,duration,blob:new Blob([header,segment],{type:'video/x-matroska'})};
  }
  return {append,result};
}
export function trimMkv(input,from,to){
  const writer=mkvWriter();
  writer.append(input,from,to);
  return writer.result();
}
