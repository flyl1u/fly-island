/** Preserve natural lines while sending paragraphs together instead of one HTTP request per OCR row. */
export function translationBlocks(lines:string[],limit=1200){
  const result:string[]=[];let current="";
  for(const line of lines){
    for(let start=0;start<line.length;start+=limit){const text=line.slice(start,start+limit);
      if(current&&current.length+text.length+1>limit){result.push(current);current="";}
      current=current?`${current}\n${text}`:text;
    }
  }
  if(current)result.push(current);return result;
}
