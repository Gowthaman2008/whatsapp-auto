import {readFile,readdir,mkdir,writeFile,stat} from 'node:fs/promises';
import {deflateRawSync,crc32} from 'node:zlib';
import {join,relative,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

export const projectRoot=fileURLToPath(new URL('../',import.meta.url));
const include=['public','server','scripts','migrations','tests','docs','package.json','package-lock.json','README.md','.env.example','.gitignore','wrangler.example.jsonc','.openai/hosting.json'];
async function filesWithin(path) {
  const entry=await stat(path).catch(()=>null);
  if (!entry) return [];
  if (entry.isFile()) return [path];
  if (!entry.isDirectory()) return [];
  const names=(await readdir(path,{withFileTypes:true})).filter(d=>d.isFile()||d.isDirectory()).map(d=>d.name).sort();
  return (await Promise.all(names.map(name=>filesWithin(join(path,name))))).flat();
}

// Conventional UTF-8 ZIP with a deterministic timestamp and indexed local file offsets.
// The same compressed file bytes back the standalone download and hosted responses.
export async function standaloneArchive() {
  const files=(await Promise.all(include.map(path=>filesWithin(join(projectRoot,path))))).flat().sort();
  const parts=[],central=[],index={};
  let offset=0;
  for (const file of files) {
    const path=relative(projectRoot,file).split('\\').join('/');
    const name=Buffer.from('PitchDesk/'+path);
    let raw=await readFile(file);
    if (path==='.openai/hosting.json') {
      const {project_id,...bindings}=JSON.parse(raw);
      raw=Buffer.from(JSON.stringify(bindings,null,2)+'\n');
    }
    const deflated=deflateRawSync(raw,{level:9}), method=deflated.length<raw.length ? 8 : 0;
    const data=method===8 ? deflated : raw, sum=crc32(raw), start=offset;
    const local=Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20,4); local.writeUInt16LE(0x800,6);
    local.writeUInt16LE(method,8); local.writeUInt16LE(33,12); local.writeUInt32LE(sum,14);
    local.writeUInt32LE(data.length,18); local.writeUInt32LE(raw.length,22); local.writeUInt16LE(name.length,26);
    parts.push(local,name,data);
    offset+=local.length+name.length;
    if (path.startsWith('public/')) index['/'+path.slice(7)]=[offset,data.length,method];
    offset+=data.length;
    const record=Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50); record.writeUInt16LE(20,4); record.writeUInt16LE(20,6);
    record.writeUInt16LE(0x800,8); record.writeUInt16LE(method,10); record.writeUInt16LE(33,14);
    record.writeUInt32LE(sum,16); record.writeUInt32LE(data.length,20); record.writeUInt32LE(raw.length,24);
    record.writeUInt16LE(name.length,28); record.writeUInt32LE(start,42); central.push(record,name);
  }
  const directory=Buffer.concat(central), end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(files.length,8); end.writeUInt16LE(files.length,10);
  end.writeUInt32LE(directory.length,12); end.writeUInt32LE(offset,16);
  return {bytes:Buffer.concat([...parts,directory,end]),index};
}

if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const out=resolve(process.argv[2]||join(projectRoot,'outputs/PitchDesk.zip'));
  await mkdir(new URL('.',pathToFileURL(out)),{recursive:true});
  const archive=await standaloneArchive();
  await writeFile(out,archive.bytes);
  console.log(out);
}
