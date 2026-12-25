import { type MeResponse } from '@javob/shared';
import { cache } from 'react';
import { serverApi } from './session';

/** The signed-in user and company, fetched once per request (layout and pages share it). */
export const getMe = cache(() => serverApi<MeResponse>('/auth/me'));
