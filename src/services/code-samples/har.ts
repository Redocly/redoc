export interface Request {
  method: string;
  url: string;
  httpVersion: string;
  cookies: Cookie[];
  headers: Header[];
  queryString: QueryString[];
  postData?: PostData;
  headersSize: number;
  bodySize: number;
  comment?: string;
}

export interface Cookie {
  name: string;
  value: string;
  path?: string;
  domain?: string;
  expires?: string | Date | null;
  httpOnly?: boolean;
  secure?: boolean;
  comment?: string;
}

export interface Header {
  name: string;
  value: string;
  comment?: string;
}

export interface QueryString {
  name: string;
  value: string;
  comment?: string;
}

export interface PostData {
  mimeType: string;
  params: Param[];
  text: string;
  comment?: string;
}

export interface Param {
  name: string;
  value?: string;
  fileName?: string;
  contentType?: string;
  headers?: Header[];
  comment?: string;
}
