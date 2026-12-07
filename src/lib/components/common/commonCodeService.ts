import { get } from "svelte/store";
import { rooturl } from "../../../aqtstore";

export type CommonCode = {
  parent_cd: string;
  code_id: string;
  code_nm: string;
  sort_no: number;
  option_value1: string | null;
  option_value2: string | null;
  option_value3: string | null;
  use_yn: "Y" | "N";
  del_yn?: "Y" | "N";
};

export type CommonCodeOptionField =
  | "option_value1"
  | "option_value2"
  | "option_value3";

let cachedCodes: CommonCode[] | null = null;
let loadingCodes: Promise<CommonCode[]> | null = null;

export function invalidateCommonCodes() {
  cachedCodes = null;
  loadingCodes = null;
}

export async function getCommonCodes(): Promise<CommonCode[]> {
  if (cachedCodes) return cachedCodes;
  if (loadingCodes) return loadingCodes;

  loadingCodes = (async () => {
    const response = await fetch(`${get(rooturl)}/comcode`);
    const body = await response.json();
    if (!response.ok) {
      throw new Error(body.message || `공통 코드 조회 실패 (${response.status})`);
    }
    if (!Array.isArray(body)) {
      throw new Error("공통 코드 조회 결과 형식이 올바르지 않습니다.");
    }
    cachedCodes = body as CommonCode[];
    return cachedCodes;
  })();

  try {
    return await loadingCodes;
  } catch (error) {
    loadingCodes = null;
    throw error;
  }
}
