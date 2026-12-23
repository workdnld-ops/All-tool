import { handleMemberTracking } from "../../server/member-tracking.mjs";

export const onRequest = ({request,env}) => handleMemberTracking(request,env);
