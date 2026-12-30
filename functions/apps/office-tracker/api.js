import { handleOfficeTracker } from '../../../server/office-tracker.mjs';

export const onRequest = ({request,env}) => handleOfficeTracker(request,env);
