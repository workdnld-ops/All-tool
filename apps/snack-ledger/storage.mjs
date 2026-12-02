import {applyCommand, decodeState, previewLegacy} from './model.mjs?v=1.0.0';

const USER = 'users/single-user';
export const CLOUD_PATH = USER+'/snackLedger';
const LEGACY_PATHS = {active:USER+'/lists', archived:USER+'/archivedLists', tags:USER+'/tags'};

export function createRepository(sdk, db) {
  const ledger = sdk.ref(db,CLOUD_PATH);
  let connected = false, loaded = false, fault = '';
  const ready = () => connected && loaded && !fault;
  return {
    start(onData,onConnection) {
      const status = () => onConnection(ready(),fault || (!loaded?'讀取帳本中…':connected?'已同步':'未連線，僅供查看'));
      sdk.onValue(sdk.ref(db,'.info/connected'),snapshot=>{
        connected=snapshot.val()===true; status();
      });
      sdk.onValue(ledger,snapshot=>{
        try {
          const state = decodeState(snapshot.val());
          loaded=true; fault=''; onData(state);
        } catch (error) { fault=error.message; }
        status();
      },()=>{fault='無法讀取零食櫃，請重新整理';status();});
    },
    async commit(command) {
      if (!ready()) throw new Error('尚未連上零食櫃，請稍後再試。');
      let rejection;
      const result = await sdk.runTransaction(ledger,raw=>{
        rejection=undefined;
        try { return applyCommand(raw,command); }
        catch (error) { rejection=error; return undefined; }
      },{applyLocally:false});
      if (!result.committed) throw rejection || new Error('儲存未完成，請再試一次。');
    },
    async preview() {
      if (!ready()) throw new Error('尚未連線，無法讀取採購記帳。');
      const pairs = await Promise.all(Object.entries(LEGACY_PATHS).map(async ([key,path])=>
        [key,(await sdk.get(sdk.ref(db,path))).val()]));
      return previewLegacy(Object.fromEntries(pairs));
    },
  };
}

export async function connect() {
  const [{initializeApp},sdk] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/10.12.5/firebase-database.js'),
  ]);
  const app = initializeApp({
    apiKey:'AIzaSyD6aZhiruY_wqBfNPElCsybIQvKByld6_8',
    authDomain:'money-card-6bf98.firebaseapp.com',
    databaseURL:'https://money-card-6bf98-default-rtdb.firebaseio.com',
    projectId:'money-card-6bf98',
    storageBucket:'money-card-6bf98.firebasestorage.app',
    messagingSenderId:'245245451690',
    appId:'1:245245451690:web:e939a519af0009b8d1dfd3',
  },'snack-ledger');
  return createRepository(sdk,sdk.getDatabase(app));
}
