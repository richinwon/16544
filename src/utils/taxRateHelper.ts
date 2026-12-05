// 국가별·도시별 표준 부가세(VAT/GST/Sales Tax/소비세) 세율 및 세금 자동 계산 유틸리티

const INTEGER_CURRENCIES = new Set(['KRW', 'JPY', 'VND', 'IDR', 'TWD', 'THB', 'XPF']);

// 1순위: 도시/주/자치령별 차등 세율 (국가명보다 우선 매칭)
const CITY_REGION_VAT_RULES: { match: string[]; rate: number }[] = [
  // 미국 - 무세(0%) 지역
  { match: ['괌', 'GUAM', '사이판', 'SAIPAN', '포틀랜드', 'PORTLAND', '오리건', 'OREGON', '델라웨어', 'DELAWARE', '몬태나', 'MONTANA', '뉴햄프셔', 'NEW HAMPSHIRE', '알래스카', '앵커리지', 'ALASKA'], rate: 0.0 },
  // 미국 - 하와이 (오아후/호놀룰루 4.712%, 마우이 등 기타 하와이 4.5%)
  { match: ['호놀룰루', '오아후', '와이키키', 'HONOLULU', 'OAHU', 'WAIKIKI'], rate: 0.04712 },
  { match: ['하와이', '마우이', '빅아일랜드', '카우아이', 'HAWAII', 'MAUI'], rate: 0.045 },
  // 미국 - 뉴욕
  { match: ['뉴욕', '맨해튼', '브루클린', 'NEW YORK', 'NYC', 'MANHATTAN'], rate: 0.08875 },
  // 미국 - 캘리포니아 주요 도시
  { match: ['로스앤젤레스', '할리우드', '산타모니카', '비버리힐즈', 'LOS ANGELES', 'LA'], rate: 0.095 },
  { match: ['샌프란시스코', '산호세', '실리콘밸리', 'SAN FRANCISCO', 'SAN JOSE'], rate: 0.08625 },
  { match: ['샌디에이고', '애너하임', '캘리포니아', 'SAN DIEGO', 'ANAHEIM', 'CALIFORNIA'], rate: 0.0775 },
  // 미국 - 라스베이거스 / 네바다
  { match: ['라스베이거스', '라스베가스', '네바다', 'LAS VEGAS', 'NEVADA'], rate: 0.08375 },
  // 미국 - 시애틀 / 시카고
  { match: ['시애틀', 'SEATTLE', '시카고', 'CHICAGO'], rate: 0.1025 },
  // 미국 - 보스턴 / 워싱턴DC
  { match: ['보스턴', '보스톤', 'BOSTON'], rate: 0.0625 },
  { match: ['워싱턴', 'WASHINGTON'], rate: 0.06 },
  // 미국 - 플로리다 (마이애미 / 올랜도)
  { match: ['마이애미', 'MIAMI'], rate: 0.07 },
  { match: ['올랜도', '플로리다', 'ORLANDO', 'FLORIDA'], rate: 0.065 },
  // 미국 - 텍사스 (달라스 / 휴스턴 / 오스틴)
  { match: ['달라스', '댈러스', '휴스턴', '오스틴', '텍사스', 'DALLAS', 'HOUSTON', 'AUSTIN', 'TEXAS'], rate: 0.0825 },
  // 미국 - 애틀랜타 / 덴버
  { match: ['애틀랜타', '아틀란타', 'ATLANTA'], rate: 0.089 },
  { match: ['덴버', 'DENVER'], rate: 0.0881 },

  // 캐나다 - 주/도시별 세율 (GST + PST / HST)
  { match: ['캘거리', '밴프', '에드먼턴', '앨버타', 'CALGARY', 'BANFF', 'EDMONTON', 'ALBERTA'], rate: 0.05 },
  { match: ['밴쿠버', '빅토리아', '휘슬러', 'VANCOUVER', 'VICTORIA', 'WHISTLER'], rate: 0.12 },
  { match: ['토론토', '오타와', '나이아가라', '온타리오', 'TORONTO', 'OTTAWA', 'NIAGARA', 'ONTARIO'], rate: 0.13 },
  { match: ['몬트리올', '퀘벡', 'MONTREAL', 'QUEBEC'], rate: 0.14975 },
  { match: ['핼리팩스', 'HALIFAX'], rate: 0.15 },

  // 스페인 - 카나리아 제도 (IGIC 7%, 본토 21%와 상이)
  { match: ['카나리아', '테네리페', '그란카나리아', '란사로테', 'CANARY', 'TENERIFE'], rate: 0.07 },

  // 포르투갈 - 마데이라(22%) / 아조레스(16%) (본토 23%와 상이)
  { match: ['마데이라', '푼샬', 'MADEIRA', 'FUNCHAL'], rate: 0.22 },
  { match: ['아조레스', 'AZORES'], rate: 0.16 },

  // 말레이시아 - 면세섬 (랑카위/라부안 0%)
  { match: ['랑카위', '라부안', 'LANGKAWI', 'LABUAN'], rate: 0.0 },

  // 중화권 특별행정구 (무세 0%)
  { match: ['홍콩', '마카오', 'HONG KONG', 'MACAU'], rate: 0.0 },
];

// 2순위: 국가별 표준 부가세율
const COUNTRY_VAT_RULES: { match: string[]; rate: number }[] = [
  { match: ['일본', '도쿄', '오사카', '후쿠오카', '교토', '삿포로', '오키나와', '나고야', 'JAPAN'], rate: 0.10 },
  { match: ['한국', '대한민국', '서울', '부산', '제주', '인천', 'KOREA'], rate: 0.10 },
  { match: ['태국', '방콕', '푸켓', '치앙마이', '파타야', 'THAILAND'], rate: 0.07 },
  { match: ['베트남', '다낭', '하노이', '호치민', '나트랑', '푸꾸옥', 'VIETNAM'], rate: 0.08 },
  { match: ['대만', '타이베이', '가오슝', '타이중', 'TAIWAN'], rate: 0.05 },
  { match: ['중국', '상하이', '베이징', '광저우', '칭다오', '심천', 'CHINA'], rate: 0.13 },
  { match: ['싱가포르', 'SINGAPORE'], rate: 0.09 },
  { match: ['인도네시아', '발리', '자카르타', 'INDONESIA'], rate: 0.11 },
  { match: ['말레이시아', '쿠알라룸푸르', '코타키나발루', '페낭', '조호바루', 'MALAYSIA'], rate: 0.08 },
  { match: ['필리핀', '마닐라', '세부', '보라카이', '보홀', 'PHILIPPINES'], rate: 0.12 },
  { match: ['프랑스', '파리', '니스', '리옹', 'FRANCE'], rate: 0.20 },
  { match: ['이탈리아', '로마', '밀라노', '피렌체', '베네치아', 'ITALY'], rate: 0.22 },
  { match: ['독일', '베를린', '뮌헨', '프랑크푸르트', 'GERMANY'], rate: 0.19 },
  { match: ['오스트리아', '비엔나', '빈', '잘츠부르크', 'AUSTRIA'], rate: 0.20 },
  { match: ['스위스', '취리히', '제네바', '인터라켄', '루체른', 'SWITZERLAND'], rate: 0.081 },
  { match: ['아랍에미리트', '두바이', '아부다비', 'UAE'], rate: 0.05 },
  { match: ['호주', '오스트레일리아', '시드니', '멜버른', '브리즈번', 'AUSTRALIA'], rate: 0.10 },
  { match: ['영국', '런던', '에든버러', 'UK', 'BRITAIN'], rate: 0.20 },
  { match: ['스페인', '바르셀로나', '마드리드', '세비야', '말라가', 'SPAIN'], rate: 0.21 },
  { match: ['네덜란드', '암스테르담', 'NETHERLANDS'], rate: 0.21 },
  { match: ['벨기에', '브뤼셀', 'BELGIUM'], rate: 0.21 },
  { match: ['포르투갈', '리스본', '포르투', 'PORTUGAL'], rate: 0.23 },
  { match: ['체코', '프라하', 'CZECH'], rate: 0.21 },
  { match: ['헝가리', '부다페스트', 'HUNGARY'], rate: 0.27 },
  { match: ['폴란드', '바르샤바', '크라쿠프', 'POLAND'], rate: 0.23 },
  { match: ['그리스', '아테네', '산토리니', 'GREECE'], rate: 0.24 },
  { match: ['튀르키예', '터키', '이스탄불', '카파도키아', 'TURKEY', 'TURKIYE'], rate: 0.20 },
  { match: ['덴마크', '코펜하겐', '노르웨이', '오슬로', '스웨덴', '스톡홀름', '크로아티아', '두브로브니크', '자그레브'], rate: 0.25 },
  { match: ['핀란드', '헬싱키', 'FINLAND'], rate: 0.255 },
  { match: ['멕시코', '칸쿤', '멕시코시티', 'MEXICO'], rate: 0.16 },
  { match: ['미국', 'USA', 'US'], rate: 0.08 },
  { match: ['캐나다', 'CANADA'], rate: 0.12 },
  { match: ['뉴질랜드', '오클랜드', '퀸스타운', 'NEW ZEALAND'], rate: 0.15 },
  { match: ['팔라우', '코로르', '멜레케오크', '펠렐리우', '바벨다오브', '아이라이', 'PALAU', 'KOROR'], rate: 0.10 },
  { match: ['타히티', '프랑스령 폴리네시아', '폴리네시아', '파페에테', '보라보라', '무레아', '랑이로아', '라이아테아', '타하', 'TAHITI', 'PAPEETE', 'BORA BORA', 'MOOREA', 'FRENCH POLYNESIA'], rate: 0.16 },
];

const CURRENCY_FALLBACK_VAT_RATES: Record<string, number> = {
  JPY: 0.10,
  KRW: 0.10,
  EUR: 0.20,
  CNY: 0.13,
  USD: 0.08,
  THB: 0.07,
  VND: 0.08,
  TWD: 0.05,
  SGD: 0.09,
  IDR: 0.11,
  CHF: 0.081,
  AED: 0.05,
  AUD: 0.10,
  GBP: 0.20,
  XPF: 0.16,
};

/**
 * 국가명·도시명과 통화 코드를 기준으로 해당 지역/국가의 표준 부가세율(예: 0.10 = 10%)을 반환합니다.
 * 1순위: 도시/주별 차등 세율 -> 2순위: 국가별 표준 세율 -> 3순위: 통화별 기본 세율
 */
export function getCountryVatRate(countryOrCity?: string, currency?: string, itemName?: string): number {
  const upperLoc = String(countryOrCity || '').trim().toUpperCase();
  if (upperLoc) {
    // 1. 도시/주별 세분화 세율 우선 매칭
    const cityMatched = CITY_REGION_VAT_RULES.find((rule) =>
      rule.match.some((kw) => upperLoc.includes(kw.toUpperCase()))
    );
    if (cityMatched) {
      return cityMatched.rate;
    }

    // 2. 국가별 표준 세율 매칭
    const countryMatched = COUNTRY_VAT_RULES.find((rule) =>
      rule.match.some((kw) => upperLoc.includes(kw.toUpperCase()))
    );
    if (countryMatched) {
      // 일본 식음료 품목은 8% 경감세율 적용
      if (
        countryMatched.rate === 0.10 &&
        ['일본', '도쿄', '오사카', '후쿠오카', '교토', '삿포로', '오키나와', '나고야', 'JAPAN'].some((kw) =>
          upperLoc.includes(kw)
        ) &&
        itemName &&
        /식품|음료|과자|초콜릿|스낵|사탕|젤리|빵|녹차|말차|커피|라면|간식|디저트|쿠키|케이크|도쿄바나나|로이스|키캣|포키|snack|chocolate|candy|cookie|tea|coffee|drink|beverage|food|ramen|matcha|sweets/i.test(
          itemName.toLowerCase()
        )
      ) {
        return 0.08;
      }
      return countryMatched.rate;
    }
  }

  // 3. 통화별 기본 세율 폴백
  const upperCurr = String(currency || '').trim().toUpperCase();
  if (upperCurr && upperCurr in CURRENCY_FALLBACK_VAT_RATES) {
    return CURRENCY_FALLBACK_VAT_RATES[upperCurr];
  }
  return 0.10;
}

/**
 * 세금 포함 결제 금액(priceLocal)에서 지역/국가별 세율에 따른 세금액을 자동 산출합니다.
 * 공식: tax = priceLocal * (rate / (1 + rate))
 */
export function calculateAutoTaxLocal(
  priceLocal: number,
  countryOrCity?: string,
  currency?: string,
  itemName?: string
): number {
  if (!Number.isFinite(priceLocal) || priceLocal <= 0) return 0;
  const rate = getCountryVatRate(countryOrCity, currency, itemName);
  if (rate <= 0) return 0;

  const rawTax = priceLocal * (rate / (1 + rate));
  const upperCurr = String(currency || 'USD').trim().toUpperCase();
  if (INTEGER_CURRENCIES.has(upperCurr)) {
    return Math.max(0, Math.round(rawTax));
  }
  return Math.max(0, Math.round(rawTax * 100) / 100);
}
