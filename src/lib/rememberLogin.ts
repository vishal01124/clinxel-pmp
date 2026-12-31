import type {Portal} from './workspace';

type Mode='pmp'|'platform';
type PreferenceStore=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
const keyFor=(mode:Mode,portal:Portal)=>`clinxel:remember-email:v1:${mode}:${portal}`;

// This preference stores only the opted-in account email, never a password or token.
export function rememberedEmail(mode:Mode,portal:Portal,storage?:PreferenceStore):string {
 try{return (storage??globalThis.localStorage).getItem(keyFor(mode,portal))??'';}catch{return '';}
}
export function setRememberedEmail(mode:Mode,portal:Portal,email:string|null,storage?:PreferenceStore):void {
 try{
  const target=storage??globalThis.localStorage,key=keyFor(mode,portal);
  if(email)target.setItem(key,email);
  else target.removeItem(key);
 }catch{/* A blocked storage preference must not block sign-in. */}
}

// Passwords belong in the browser's own credential manager, not application storage.
// Standard username/current-password form attributes cover browsers without this API.
export async function offerBrowserPasswordSave(email:string,password:string):Promise<void> {
 try{
  const PasswordCredential=(window as Window & {PasswordCredential?:new (data:{id:string;password:string})=>Credential}).PasswordCredential;
  if(window.isSecureContext&&PasswordCredential&&navigator.credentials?.store){
   await navigator.credentials.store(new PasswordCredential({id:email,password}));
  }
 }catch{/* A declined or unsupported browser save must not block authentication. */}
}


// Only ask the browser for a password belonging to the selected remembered account.
// The browser controls consent and availability; this never signs in or persists a password.
export async function readBrowserPassword(email:string,mediation:'silent'|'required'='silent'):Promise<string|null> {
 const account=email.trim().toLowerCase();
 if(!account)return null;
 try{
  const PasswordCredential=(window as Window & {PasswordCredential?:unknown}).PasswordCredential;
  if(!window.isSecureContext||!PasswordCredential||!navigator.credentials?.get)return null;
  const credential=await navigator.credentials.get({password:true,mediation} as CredentialRequestOptions & {password:boolean});
  if(!credential||credential.type!=='password'||credential.id.trim().toLowerCase()!==account)return null;
  const password=(credential as Credential & {password?:unknown}).password;
  return typeof password==='string'&&password?password:null;
 }catch{return null;}
}
