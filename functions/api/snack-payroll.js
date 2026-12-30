import { handleSnackPayroll } from '../../server/snack-payroll.mjs';

export const onRequest = ({request,env}) => handleSnackPayroll(request,env);
