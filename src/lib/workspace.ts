import type { NavSection } from '../types';
export const ROLE_NAV:Record<string,NavSection[]> = {
 'System Administrator':['dashboard','management','access','sites','reports','crfStudio','intelligent','epro36','analysis','quality','demo','phase0'],
 'Sponsor':['dashboard','management','access','reports','crfStudio','intelligent','epro36','analysis','quality','demo'],
 'CRO Project Manager':['dashboard','management','sites','monitoring','deviations','reports','phase0'],
 'Clinical Research Coordinator':['dashboard','management','sites','patients','baseline','followups','queries','safety','devices','deviations','documents'],
 'Clinical Research Associate':['dashboard','management','sites','patients','baseline','followups','queries','monitoring','safety','devices','deviations','documents'],
 'Principal Investigator':['dashboard','management','sites','patients','baseline','followups','queries','safety','devices','deviations','documents'],
 'Data Manager':['dashboard','management','sites','patients','baseline','followups','queries','monitoring','reports','locks','phase0'],
 'QA Officer':['dashboard','management','sites','monitoring','deviations','audit','phase0'],
 'Medical Monitor':['dashboard','management','sites','patients','safety'],
 'Finance Officer':['dashboard','management'],
};
export const ROLE_LABEL:Record<string,string> = {'Clinical Research Coordinator':'CRC','Clinical Research Associate':'CRA','Principal Investigator':'PI','System Administrator':'Sponsor Super Admin','Sponsor':'Sponsor','CRO Project Manager':'Project Manager','Data Manager':'Data Manager','QA Officer':'QA Officer','Medical Monitor':'Medical Monitor','Finance Officer':'Finance Officer'};
export const SITE_ROLES=['Clinical Research Coordinator','Clinical Research Associate','Principal Investigator','Medical Monitor'];
export const SINGLE_SITE_ROLES=['Clinical Research Coordinator','Principal Investigator'];

export type Portal='site'|'cro'|'sponsor'|'owner';
export const portalForRole=(role:string):Portal|null=>['Principal Investigator','Clinical Research Coordinator'].includes(role)?'site':['System Administrator','Sponsor'].includes(role)?'sponsor':Object.prototype.hasOwnProperty.call(ROLE_NAV,role)?'cro':null;
