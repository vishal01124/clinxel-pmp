import React, {createContext, useContext, useState} from 'react';
import {Moon, Sun} from 'lucide-react';
import './workspace.css';

const key = 'vilokzent.pmp.theme';
const Theme = createContext({dark:false, toggle:()=>{}});

export function WorkspaceTheme({children}:{children:React.ReactNode}) {
  const [dark,setDark] = useState(()=>{
    try {return localStorage.getItem(key)==='dark'} catch {return false}
  });
  function toggle(){
    setDark(!dark);
    try {localStorage.setItem(key,dark?'light':'dark')} catch { /* Session only */ }
  }
  return <Theme.Provider value={{dark,toggle}}>
    <div className="vz-ui" data-theme={dark?'dark':'light'}>{children}</div>
  </Theme.Provider>;
}

export function ThemeSwitch(){
  const {dark,toggle}=useContext(Theme);
  return <button type="button" className="vz-toggle" aria-label="Dark mode" aria-pressed={dark} onClick={toggle}>
    {dark?<Sun size={16}/>:<Moon size={16}/>}{dark?'Light':'Dark'}
  </button>;
}
