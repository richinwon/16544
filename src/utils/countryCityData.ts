// 국가명 및 국가별 연동 도시 리스트 + 한글 초성 점진 검색 유틸리티

export const COUNTRY_CITY_MAP: Record<string, string[]> = {
  일본: ['도쿄', '오사카', '후쿠오카', '교토', '삿포로', '오키나와', '나고야', '고베', '요코하마', '히로시마'],
  미국: [
    '하와이', '호놀룰루', '괌', '사이판', '뉴욕', '로스앤젤레스', '샌프란시스코',
    '샌디에이고', '라스베이거스', '시애틀', '시카고', '보스턴', '워싱턴',
    '마이애미', '올랜도', '달라스', '휴스턴', '오스틴', '애틀랜타', '덴버', '포틀랜드', '알래스카', '마우이',
  ],
  태국: ['방콕', '푸켓', '치앙마이', '파타야', '크라비', '코사무이'],
  베트남: ['다낭', '하노이', '호치민', '나트랑', '푸꾸옥', '호이안', '달랏'],
  대만: ['타이베이', '가오슝', '타이중', '타이난', '화롄'],
  중국: ['상하이', '베이징', '광저우', '칭다오', '심천', '청두', '시안', '항저우', '하얼빈'],
  홍콩: ['홍콩', '침사추이', '센트럴'],
  마카오: ['마카오', '코타이'],
  싱가포르: ['싱가포르', '센토사'],
  인도네시아: ['발리', '자카르타', '롬복', '족자카르타'],
  말레이시아: ['쿠알라룸푸르', '코타키나발루', '페낭', '조호바루', '랑카위', '라부안'],
  필리핀: ['세부', '마닐라', '보라카이', '보홀', '클락', '팔라완'],
  프랑스: ['파리', '니스', '리옹', '마르세유', '보르도', '스트라스부르', '몽생미셸'],
  이탈리아: ['로마', '밀라노', '피렌체', '베네치아', '나폴리', '볼로냐', '시칠리아'],
  독일: ['베를린', '뮌헨', '프랑크푸르트', '함부르크', '쾰른', '드레스덴'],
  오스트리아: ['비엔나', '잘츠부르크', '할슈타트', '인스브루크'],
  스위스: ['취리히', '인터라켄', '루체른', '제네바', '베른', '체르마트', '바젤'],
  영국: ['런던', '에든버러', '맨체스터', '옥스퍼드', '리버풀'],
  스페인: ['바르셀로나', '마드리드', '세비야', '말라가', '그라나다', '발렌시아', '테네리페', '카나리아'],
  포르투갈: ['리스본', '포르투', '마데이라', '아조레스'],
  네덜란드: ['암스테르담', '로테르담', '헤이그'],
  벨기에: ['브뤼셀', '브뤼헤', '안트베르펜'],
  체코: ['프라하', '체스키크룸로프', '브르노'],
  헝가리: ['부다페스트'],
  폴란드: ['바르샤바', '크라쿠프'],
  그리스: ['아테네', '산토리니', '미코노스', '크레타'],
  튀르키예: ['이스탄불', '카파도키아', '안탈리아', '이즈미르'],
  크로아티아: ['두브로브니크', '자그레브', '스플리트'],
  덴마크: ['코펜하겐'],
  노르웨이: ['오슬로', '베르겐', '트롬쇠'],
  스웨덴: ['스톡홀름', '예테보리'],
  핀란드: ['헬싱키', '로바니에미'],
  아랍에미리트: ['두바이', '아부다비'],
  호주: ['시드니', '멜버른', '브리즈번', '골드코스트', '퍼스', '케언즈'],
  뉴질랜드: ['오클랜드', '퀸스타운', '크라이스트처치', '로토루아'],
  팔라우: ['코로르', '멜레케오크', '펠렐리우', '바벨다오브', '아이라이'],
  타히티: ['파페에테', '보라보라', '무레아', '랑이로아', '라이아테아', '타하'],
  캐나다: ['밴쿠버', '토론토', '몬트리올', '캘거리', '밴프', '퀘벡', '빅토리아', '오타와', '핼리팩스'],
  멕시코: ['칸쿤', '멕시코시티', '로스카보스'],
  한국: ['서울', '부산', '제주', '인천', '경주', '강릉'],
};

export const COUNTRY_CURRENCY_MAP: Record<string, string> = {
  일본: 'JPY',
  미국: 'USD',
  태국: 'THB',
  베트남: 'VND',
  대만: 'TWD',
  중국: 'CNY',
  홍콩: 'HKD',
  마카오: 'MOP',
  싱가포르: 'SGD',
  인도네시아: 'IDR',
  말레이시아: 'MYR',
  필리핀: 'PHP',
  프랑스: 'EUR',
  이탈리아: 'EUR',
  독일: 'EUR',
  오스트리아: 'EUR',
  스위스: 'CHF',
  영국: 'GBP',
  스페인: 'EUR',
  포르투갈: 'EUR',
  네덜란드: 'EUR',
  벨기에: 'EUR',
  체코: 'CZK',
  헝가리: 'HUF',
  폴란드: 'PLN',
  그리스: 'EUR',
  튀르키예: 'TRY',
  크로아티아: 'EUR',
  덴마크: 'DKK',
  노르웨이: 'NOK',
  스웨덴: 'SEK',
  핀란드: 'EUR',
  아랍에미리트: 'AED',
  호주: 'AUD',
  뉴질랜드: 'NZD',
  팔라우: 'USD',
  타히티: 'XPF',
  캐나다: 'CAD',
  멕시코: 'MXN',
  한국: 'KRW',
};

/**
 * 국가명·도시명에 해당하는 기본 현지 통화 코드를 반환합니다.
 * 매칭되지 않으면 null을 반환합니다.
 */
export function getCurrencyForCountry(country?: string, city?: string): string | null {
  const c = String(country || '').trim();
  const t = String(city || '').trim();
  if (c && COUNTRY_CURRENCY_MAP[c]) return COUNTRY_CURRENCY_MAP[c];
  const combined = `${c} ${t}`.trim();
  if (!combined) return null;

  for (const [countryKey, curr] of Object.entries(COUNTRY_CURRENCY_MAP)) {
    if (combined.includes(countryKey)) return curr;
    const cities = COUNTRY_CITY_MAP[countryKey];
    if (cities && cities.some((cityName) => combined.includes(cityName))) {
      return curr;
    }
  }
  return null;
}

export const COUNTRY_LIST: string[] = Object.keys(COUNTRY_CITY_MAP);

export const ALL_CITY_LIST: string[] = Array.from(
  new Set(Object.values(COUNTRY_CITY_MAP).flat())
);

/**
 * 선택된 국가에 연동된 도시 목록을 우선 반환합니다.
 * 국가가 선택되지 않았거나 매핑이 없으면 전체 도시 목록을 반환합니다.
 */
export function getCitiesForCountry(country?: string): string[] {
  const trimmed = String(country || '').trim();
  if (!trimmed) return ALL_CITY_LIST;
  if (COUNTRY_CITY_MAP[trimmed]) return COUNTRY_CITY_MAP[trimmed];
  const matchedKey = COUNTRY_LIST.find(
    (k) => trimmed.includes(k) || k.includes(trimmed)
  );
  if (matchedKey) return COUNTRY_CITY_MAP[matchedKey];
  return ALL_CITY_LIST;
}

const CHOSEONG_LIST = [
  'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ',
  'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
];

const CHOSEONG_SET = new Set(CHOSEONG_LIST);

function getChoseongChar(ch: string): string {
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const idx = Math.floor((code - 0xac00) / 588);
    return CHOSEONG_LIST[idx] || ch;
  }
  return ch;
}

/**
 * 한글 초성(예: 'ㅇ', 'ㅇㅂ', 'ㄷㅋ') 및 일반 문자 혼합 입력에 대한 점진적 매칭 점수를 반환합니다.
 * 반환값: -1(불일치), 0(접두 일치 최우선), 1(부분 일치)
 */
export function getKoreanSearchScore(target: string, rawQuery: string): number {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return 0;

  const targetLower = target.toLowerCase();
  if (targetLower.startsWith(query)) return 0;
  if (targetLower.includes(query)) return 1;

  // 초성 / 혼합 문자 점진 매칭 (각 글자 단위로 초성 또는 완성형 글자 비교)
  const tChars = Array.from(targetLower);
  const qChars = Array.from(query);
  if (qChars.length > tChars.length) return -1;

  for (let start = 0; start <= tChars.length - qChars.length; start++) {
    let matched = true;
    for (let i = 0; i < qChars.length; i++) {
      const qc = qChars[i];
      const tc = tChars[start + i];
      if (CHOSEONG_SET.has(qc)) {
        if (getChoseongChar(tc) !== qc) {
          matched = false;
          break;
        }
      } else if (tc !== qc) {
        matched = false;
        break;
      }
    }
    if (matched) {
      return start === 0 ? 0 : 1;
    }
  }

  return -1;
}

export function filterOptionsByKoreanSearch(options: string[], query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return options;

  const scored: { value: string; score: number }[] = [];
  options.forEach((opt) => {
    const score = getKoreanSearchScore(opt, trimmed);
    if (score >= 0) {
      scored.push({ value: opt, score });
    }
  });

  scored.sort((a, b) => a.score - b.score);
  return scored.map((item) => item.value);
}
