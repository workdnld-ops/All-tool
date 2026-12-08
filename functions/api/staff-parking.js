import { handleStaffParking } from '../../server/staff-parking.mjs';

export const onRequest = ({ request, env }) => handleStaffParking(request, env);
