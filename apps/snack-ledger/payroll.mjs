import { normalizePayroll } from './model.mjs?v=1.9.0';

const legacyKey='snack-ledger:payroll';
export function payrollRepository(fetcher=fetch) {
  async function request(options={}) {
    const response=await fetcher('/api/snack-payroll',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(10000),...options});
    if (response.status===409) throw Object.assign(new Error('薪轉帳號已在別台裝置更新，請重新開啟設定。'),{conflict:true});
    if (!response.ok) throw new Error('無法同步薪轉帳號，請確認連線後再試。');
    const {revision,payroll}=await response.json(), normalized=normalizePayroll(payroll);
    if (!Number.isSafeInteger(revision) || revision<0 || (revision===0 ? payroll!==null : !normalized)) throw new Error('無法讀取薪轉帳號。');
    return {revision,payroll:normalized};
  }
  const save=(revision,payroll)=>request({method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,payroll})});
  return {
    save,
    async load(storage) {
      const data=await request();
      if (data.revision!==0) return data;
      let legacy;
      try { legacy=normalizePayroll(JSON.parse(storage.localStorage.getItem(legacyKey))); } catch { /* No readable local data. */ }
      if (!legacy) return data;
      try { return await save(0,legacy); }
      catch (error) { if (error.conflict) return request(); throw error; }
    },
  };
}
