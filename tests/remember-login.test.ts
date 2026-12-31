import assert from 'node:assert/strict';
import {test} from 'node:test';
import {rememberedEmail,setRememberedEmail,offerBrowserPasswordSave,readBrowserPassword} from '../src/lib/rememberLogin';

test('remembered email is opt-in, scoped to portal and workspace, and removable',()=>{
 const values=new Map<string,string>();
 const storage={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value);},removeItem:(key:string)=>{values.delete(key);}};
 assert.equal(rememberedEmail('pmp','site',storage),'');
 setRememberedEmail('pmp','site','site@example.test',storage);
 assert.equal(rememberedEmail('pmp','site',storage),'site@example.test');
 assert.equal(rememberedEmail('pmp','cro',storage),'');
 assert.equal(rememberedEmail('platform','site',storage),'');
 setRememberedEmail('platform','site','other@example.test',storage);
 assert.deepEqual([...values.values()],['site@example.test','other@example.test']);
 setRememberedEmail('pmp','site',null,storage);
 assert.equal(rememberedEmail('pmp','site',storage),'');
 assert.equal(rememberedEmail('platform','site',storage),'other@example.test');
});

test('blocked browser storage does not prevent login',()=>{
 const blocked=()=>{throw new Error('Storage disabled');};
 const storage={getItem:blocked,setItem:blocked,removeItem:blocked};
 assert.equal(rememberedEmail('pmp','sponsor',storage),'');
 assert.doesNotThrow(()=>setRememberedEmail('pmp','sponsor','sponsor@example.test',storage));
 assert.doesNotThrow(()=>setRememberedEmail('pmp','sponsor',null,storage));
});

test('password save delegates to the browser, skips insecure/unsupported contexts, and tolerates cancellation',async()=>{
 const restore=new Map(['window','navigator','localStorage'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const calls:unknown[]=[];
 const fakeWindow={isSecureContext:true,PasswordCredential:class{constructor(public data:{id:string;password:string}){}}};
 const manager={store:async(credential:unknown)=>{calls.push(credential);}};
 try{
  Object.defineProperty(globalThis,'window',{configurable:true,value:fakeWindow});
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{credentials:manager}});
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get:()=>{throw new Error('Do not use app storage for passwords');}});
  await offerBrowserPasswordSave('site@example.test','synthetic-password');
  assert.equal(calls.length,1);
  assert.deepEqual((calls[0] as {data:unknown}).data,{id:'site@example.test',password:'synthetic-password'});
  fakeWindow.isSecureContext=false;
  await offerBrowserPasswordSave('site@example.test','synthetic-password');
  assert.equal(calls.length,1);
  fakeWindow.isSecureContext=true;
  manager.store=async()=>{throw new Error('User declined');};
  await assert.doesNotReject(offerBrowserPasswordSave('site@example.test','synthetic-password'));
  Object.defineProperty(globalThis,'window',{configurable:true,value:{isSecureContext:true}});
  await assert.doesNotReject(offerBrowserPasswordSave('site@example.test','synthetic-password'));
 }finally{
  for(const [key,descriptor] of restore)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else Reflect.deleteProperty(globalThis,key);
 }
});


test('saved passwords are requested from the browser for the exact selected account only',async()=>{
 const restore=new Map(['window','navigator','localStorage'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const calls:unknown[]=[];
 let result:unknown={type:'password',id:'site@example.test',password:'synthetic-password'};
 const fakeWindow={isSecureContext:true,PasswordCredential:class{}};
 const manager={get:async(options:unknown)=>{calls.push(options);return result;}};
 try{
  Object.defineProperty(globalThis,'window',{configurable:true,value:fakeWindow});
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{credentials:manager}});
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get:()=>{throw new Error('Passwords must not use app storage');}});
  assert.equal(await readBrowserPassword('  SITE@example.test  '),'synthetic-password');
  assert.deepEqual(calls[0],{password:true,mediation:'silent'});
  assert.equal(await readBrowserPassword('cro@example.test','required'),null);
  assert.deepEqual(calls[1],{password:true,mediation:'required'});
  result={type:'public-key',id:'site@example.test',password:'synthetic-password'};
  assert.equal(await readBrowserPassword('site@example.test'),null);
  result=null;assert.equal(await readBrowserPassword('site@example.test'),null);
  const before=calls.length;
  assert.equal(await readBrowserPassword(''),null);
  fakeWindow.isSecureContext=false;
  assert.equal(await readBrowserPassword('site@example.test'),null);
  assert.equal(calls.length,before);
  fakeWindow.isSecureContext=true;
  manager.get=async()=>{throw new Error('Browser denied access')};
  assert.equal(await readBrowserPassword('site@example.test'),null);
  Object.defineProperty(globalThis,'window',{configurable:true,value:{isSecureContext:true}});
  assert.equal(await readBrowserPassword('site@example.test'),null);
 }finally{
  for(const [key,descriptor] of restore)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else Reflect.deleteProperty(globalThis,key);
 }
});
