import {mkdir,access} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {projectRoot} from './standalone.mjs';

const dist=join(projectRoot,'dist');
await access(join(dist,'server/index.js'));
await mkdir(join(projectRoot,'outputs'),{recursive:true});
const out=resolve(process.argv[2] || join(projectRoot,'outputs/PitchDesk-site.tar.gz'));
execFileSync('tar',['--hard-dereference','-czf',out,'-C',projectRoot,'.openai/hosting.json','dist','-C',dist,'drizzle'],{stdio:'inherit'});
console.log(out);
