import {protectToolbox} from '../server/toolbox-auth.mjs';
import {OFFICE_PATH, officeFiles} from '../server/office-tracker.mjs';

export const onRequest = context => {
  const path=new URL(context.request.url).pathname;
  if (path===OFFICE_PATH+'api' || context.request.method==='GET' && officeFiles.has(path)) return context.next();
  return protectToolbox(context);
};
