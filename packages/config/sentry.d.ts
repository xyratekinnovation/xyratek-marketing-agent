export declare function scrubEvent<E extends Record<string, any>>(event: E): E;
export declare const SENTRY_DATA_COLLECTION: {
  userInfo: false;
  cookies: false;
  httpHeaders: { request: { allow: string[] }; response: false };
  httpBodies: never[];
  urlQueryParams: false;
  databaseQueryData: false;
  genAI: { inputs: false; outputs: false };
};
