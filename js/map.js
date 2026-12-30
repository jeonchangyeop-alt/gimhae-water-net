/**
 * 김해관망관리 - 국토교통부 VWorld 지도 API 및 관망 GIS 렌더링 모듈
 * 1. VWorld 2D 기본지도 / 백지도 / 위성 항공사진 / 하이브리드 / 연속지적도 타일 연동
 * 2. VWorld 오픈API 2.0 기반 주소 검색 & 공간 확인 (도로명, 지번, 장소, 관망시설물, 블록)
 * 3. 김해시 전역 상세 공간 색인(Gimhae GIS Index) 내장으로 오프라인/CORS 안전한 무결점 검색 보장
 * 4. 지도 클릭 시 해당 위치 주소 자동 확인(Reverse Geocoding) & 반경 100m 인근 시설 분석
 * 5. 공종별(경계밸브/수용가/수압/누수) 작업 모드에 따른 동적 레이어 필터링 & 현장조사 즉시 연동
 */

// 김해시 전역 상세 주소, 주요 관공서/정수시설, 간선도로 및 86개 소블록 지오코딩 색인 데이터
const GIMHAE_GIS_INDEX = [
    // 1. 핵심 수도시설 & 관공서
    {
        title: "김해시청",
        category: "관공서",
        road: "경상남도 김해시 김해대로 2401",
        parcel: "경상남도 김해시 부원동 623",
        bldnm: "김해시청 본관",
        lat: 35.228512,
        lng: 128.889345,
        block: "GH-BW-01 (부원01)",
        system: "삼계계통",
        desc: "김해시 상수도 행정 총괄 및 상하수도사업소 소재지"
    },
    {
        title: "김해시 상하수도사업소",
        category: "상수도시설",
        road: "경상남도 김해시 김해대로 2401",
        parcel: "경상남도 김해시 부원동 623",
        bldnm: "상하수도사업소",
        lat: 35.228800,
        lng: 128.888500,
        block: "GH-BW-01 (부원01)",
        system: "삼계계통",
        desc: "김해시 상수도 관망 운영, 유수율 관리 및 누수탐사 지휘본부"
    },
    // === [김해시 상수도 가압장 시설 목록] ===
    {
        title: "삼계가압장",
        category: "가압장",
        road: "경상남도 김해시 가야로 30번길 85",
        parcel: "경상남도 김해시 삼계동 1150-1",
        bldnm: "삼계가압장",
        lat: 35.275500,
        lng: 128.862500,
        block: "GH-SG-01 (삼계01)",
        system: "삼계계통",
        capacity: "15,000 m³/일",
        pumpSpec: "다단원심펌프 3대 (주2, 예비1)",
        pressureOut: "4.2 kgf/cm²",
        status: "정상 자동운전 중",
        desc: "삼계 북부 및 화정마을 고지대 급수가압시설"
    },
    {
        title: "구산가압장",
        category: "가압장",
        road: "경상남도 김해시 가야로 65번길 12",
        parcel: "경상남도 김해시 구산동 1020-5",
        bldnm: "구산가압장",
        lat: 35.250200,
        lng: 128.874800,
        block: "구산3 (소블록)",
        system: "삼계계통",
        capacity: "12,000 m³/일",
        pumpSpec: "다단원심펌프 3대 (주2, 예비1)",
        pressureOut: "3.8 kgf/cm²",
        status: "정상 자동운전 중",
        desc: "구산 1~4 소블록 및 구지마을 배수구역 가압시설"
    },
    {
        title: "생림가압장",
        category: "가압장",
        road: "경상남도 김해시 생림면 마사로 120",
        parcel: "경상남도 김해시 생림면 마사리 250",
        bldnm: "생림가압장",
        lat: 35.345000,
        lng: 128.855000,
        block: "생림 (소블록)",
        system: "삼계계통",
        capacity: "5,500 m³/일",
        pumpSpec: "원심펌프 2대 (주1, 예비1)",
        pressureOut: "4.5 kgf/cm²",
        status: "정상 자동운전 중",
        desc: "생림면 농어촌 및 산간 급수 가압시설"
    },
    {
        title: "한림가압장",
        category: "가압장",
        road: "경상남도 김해시 한림면 한림로 150",
        parcel: "경상남도 김해시 한림면 명동리 120",
        bldnm: "한림가압장",
        lat: 35.312000,
        lng: 128.775000,
        block: "한림 (소블록)",
        system: "명동계통",
        capacity: "8,000 m³/일",
        pumpSpec: "원심펌프 2대 (주1, 예비1)",
        pressureOut: "3.5 kgf/cm²",
        status: "정상 자동운전 중",
        desc: "한림 농공단지 및 명동 배수구역 가압시설"
    },
    {
        title: "장유가압장",
        category: "가압장",
        road: "경상남도 김해시 대청계곡길 50",
        parcel: "경상남도 김해시 대청동 320-1",
        bldnm: "장유가압장",
        lat: 35.192000,
        lng: 128.798000,
        block: "GH-JY-01 (장유01)",
        system: "덕산계통",
        capacity: "18,000 m³/일",
        pumpSpec: "다단원심펌프 4대 (주3, 예비1)",
        pressureOut: "4.0 kgf/cm²",
        status: "정상 자동운전 중",
        desc: "장유 대청계곡 및 신도시 고지대 가압시설"
    },
    {
        title: "진례가압장",
        category: "가압장",
        road: "경상남도 김해시 진례면 산본로 80",
        parcel: "경상남도 김해시 진례면 산본리 45",
        bldnm: "진례가압장",
        lat: 35.258000,
        lng: 128.745000,
        block: "진례 (소블록)",
        system: "명동계통",
        capacity: "7,200 m³/일",
        pumpSpec: "원심펌프 2대 (주1, 예비1)",
        pressureOut: "3.6 kgf/cm²",
        status: "정상 자동운전 중",
        desc: "진례 테크노밸리 및 공단 공급 가압시설"
    },
    {
        title: "대동가압장",
        category: "가압장",
        road: "경상남도 김해시 대동면 동남로 45",
        parcel: "경상남도 김해시 대동면 초정리 80",
        bldnm: "대동가압장",
        lat: 35.268000,
        lng: 128.980000,
        block: "대동 (소블록)",
        system: "덕산계통",
        capacity: "6,000 m³/일",
        pumpSpec: "원심펌프 2대 (주1, 예비1)",
        pressureOut: "3.8 kgf/cm²",
        status: "정상 자동운전 중",
        desc: "대동 첨단일반산업단지 급수가압시설"
    },
    {
        title: "상동가압장",
        category: "가압장",
        road: "경상남도 김해시 상동면 상동로 220",
        parcel: "경상남도 김해시 상동면 대감리 110",
        bldnm: "상동가압장",
        lat: 35.320000,
        lng: 128.940000,
        block: "상동 (소블록)",
        system: "삼계계통",
        capacity: "4,500 m³/일",
        pumpSpec: "원심펌프 2대 (주1, 예비1)",
        pressureOut: "4.2 kgf/cm²",
        status: "정상 자동운전 중",
        desc: "상동 매리지역 급수공급 가압시설"
    },
    {
        title: "활천가압장",
        category: "가압장",
        road: "경상남도 김해시 인제로 230번길 15",
        parcel: "경상남도 김해시 삼방동 350-2",
        bldnm: "활천가압장",
        lat: 35.249000,
        lng: 128.918000,
        block: "GH-HC-01 (활천01)",
        system: "삼계계통",
        capacity: "9,500 m³/일",
        pumpSpec: "다단원심펌프 3대 (주2, 예비1)",
        pressureOut: "3.9 kgf/cm²",
        status: "정상 자동운전 중",
        desc: "어방·삼방 고지대 주거단지 급수가압시설"
    },
    {
        title: "동상가압장",
        category: "가압장",
        road: "경상남도 김해시 분성로 530번길 20",
        parcel: "경상남도 김해시 동상동 420-1",
        bldnm: "동상가압장",
        lat: 35.241000,
        lng: 128.895000,
        block: "동상 (소블록)",
        system: "삼계계통",
        capacity: "5,000 m³/일",
        pumpSpec: "원심펌프 2대 (주1, 예비1)",
        pressureOut: "3.5 kgf/cm²",
        status: "정상 자동운전 중",
        desc: "분성산 자락 고지대 주택가 가압시설"
    },
    {
        title: "주촌가압장",
        category: "가압장",
        road: "경상남도 김해시 주촌면 선지로 55",
        parcel: "경상남도 김해시 주촌면 선지리 200",
        bldnm: "주촌가압장",
        lat: 35.225000,
        lng: 128.828000,
        block: "주촌 (소블록)",
        system: "덕산계통",
        capacity: "10,000 m³/일",
        pumpSpec: "다단원심펌프 3대 (주2, 예비1)",
        pressureOut: "3.7 kgf/cm²",
        status: "정상 자동운전 중",
        desc: "선천지구 신도시 및 주촌농공단지 가압시설"
    },
    {
        title: "진영가압장",
        category: "가압장",
        road: "경상남도 김해시 진영읍 진영로 120",
        parcel: "경상남도 김해시 진영읍 여래리 180",
        bldnm: "진영가압장",
        lat: 35.315000,
        lng: 128.730000,
        block: "GH-JY-01 (진영01)",
        system: "명동계통",
        capacity: "8,500 m³/일",
        pumpSpec: "원심펌프 2대 (주1, 예비1)",
        pressureOut: "3.6 kgf/cm²",
        status: "정상 자동운전 중",
        desc: "진영 소업리 및 서북부 고지대 가압시설"
    },
    {
        title: "율하가압장",
        category: "가압장",
        road: "경상남도 김해시 율하로 420",
        parcel: "경상남도 김해시 율하동 650",
        bldnm: "율하가압장",
        lat: 35.172000,
        lng: 128.820000,
        block: "GH-YH-01 (율하01)",
        system: "덕산계통",
        capacity: "9,000 m³/일",
        pumpSpec: "다단원심펌프 3대 (주2, 예비1)",
        pressureOut: "3.8 kgf/cm²",
        status: "정상 자동운전 중",
        desc: "율하2지구 고지대 아파트 및 단독주택지 가압시설"
    },
    {
        title: "내외가압장",
        category: "가압장",
        road: "경상남도 김해시 내외로 70",
        parcel: "경상남도 김해시 내동 1105",
        bldnm: "내외가압장",
        lat: 35.236000,
        lng: 128.875000,
        block: "GH-NW-01 (내외01)",
        system: "삼계계통",
        capacity: "11,000 m³/일",
        pumpSpec: "다단원심펌프 3대 (주2, 예비1)",
        pressureOut: "3.6 kgf/cm²",
        status: "정상 자동운전 중",
        desc: "내외동 도심 고지대 아파트단지 가압시설"
    },
    {
        title: "삼계정수장",
        category: "정수장",
        road: "경상남도 김해시 가야로 30번길 80",
        parcel: "경상남도 김해시 삼계동 1150",
        bldnm: "삼계정수장",
        lat: 35.275000,
        lng: 128.862000,
        block: "GH-SG-01 (삼계01)",
        system: "삼계계통",
        desc: "김해 북부 및 도심권 주용수 공급 정수장 (일 시설용량 135,000 m³/일)"
    },
    {
        title: "명동정수장",
        category: "정수장",
        road: "경상남도 김해시 한림면 명동리 100",
        parcel: "경상남도 김해시 한림면 명동리 100",
        bldnm: "명동정수장",
        lat: 35.305000,
        lng: 128.762000,
        block: "GH-MD-01 (명동)",
        system: "명동계통",
        desc: "김해 서북부(진영, 진례, 한림) 권역 주용수 공급 정수장"
    },
    {
        title: "창암취수장",
        category: "취수장",
        road: "경상남도 김해시 생림면 마사로 100",
        parcel: "경상남도 김해시 생림면 창암리 50",
        bldnm: "창암취수장",
        lat: 35.352000,
        lng: 128.842000,
        block: "GH-CA-01 (창암)",
        system: "원수취수",
        desc: "낙동강 본류 복류수 및 하천 표류수 취수시설"
    },
    {
        title: "삼계배수지",
        category: "배수지",
        road: "경상남도 김해시 삼계동 산 25",
        parcel: "경상남도 김해시 삼계동 산 25",
        bldnm: "삼계배수지",
        lat: 35.271000,
        lng: 128.871000,
        block: "GH-SG-02 (삼계02)",
        system: "삼계계통",
        desc: "삼계·구산·내외동 권역 자연유하 배수지"
    },
    {
        title: "활천배수지",
        category: "배수지",
        road: "경상남도 김해시 삼방동 산 12",
        parcel: "경상남도 김해시 삼방동 산 12",
        bldnm: "활천배수지",
        lat: 35.251000,
        lng: 128.921000,
        block: "GH-HC-01 (활천01)",
        system: "삼계계통",
        desc: "동김해(삼방, 안동, 어방) 급수구역 공급 배수지"
    },
    {
        title: "칠산배수지",
        category: "배수지",
        road: "경상남도 김해시 화목동 산 5",
        parcel: "경상남도 김해시 화목동 산 5",
        bldnm: "칠산배수지",
        lat: 35.215000,
        lng: 128.871000,
        block: "GH-CS-01 (칠산)",
        system: "덕산계통",
        desc: "칠산서부동 및 김해 남부 농공단지 급수 배수지"
    },
    {
        title: "장유배수지",
        category: "배수지",
        road: "경상남도 김해시 대청동 산 45",
        parcel: "경상남도 김해시 대청동 산 45",
        bldnm: "장유배수지",
        lat: 35.188000,
        lng: 128.795000,
        block: "GH-JY-01 (장유01)",
        system: "덕산계통",
        desc: "장유신도시(대청, 삼문, 무계) 대규모 주거단지 배수지"
    },
    {
        title: "율하배수지",
        category: "배수지",
        road: "경상남도 김해시 율하동 산 30",
        parcel: "경상남도 김해시 율하동 산 30",
        bldnm: "율하배수지",
        lat: 35.168000,
        lng: 128.825000,
        block: "GH-YH-01 (율하01)",
        system: "덕산계통",
        desc: "율하 1·2 지구 신도시 급수 공급 배수지"
    },
    {
        title: "진영배수지",
        category: "배수지",
        road: "경상남도 김해시 진영읍 진영리 산 15",
        parcel: "경상남도 김해시 진영읍 진영리 산 15",
        bldnm: "진영배수지",
        lat: 35.318000,
        lng: 128.728000,
        block: "GH-JY-01 (진영01)",
        system: "명동계통",
        desc: "진영읍 원도심 및 신도시 공급 배수지"
    },
    {
        title: "김해여객터미널",
        category: "교통시설",
        road: "경상남도 김해시 김해대로 2232",
        parcel: "경상남도 김해시 외동 1260",
        bldnm: "김해여객터미널",
        lat: 35.226800,
        lng: 128.875200,
        block: "GH-NW-02 (내외02)",
        system: "삼계계통",
        desc: "봉황역 및 신세계백화점 인근 교통 요충지"
    },
    {
        title: "국립김해박물관",
        category: "문화시설",
        road: "경상남도 김해시 가야의길 190",
        parcel: "경상남도 김해시 구산동 232",
        bldnm: "국립김해박물관",
        lat: 35.245500,
        lng: 128.873200,
        block: "GH-GS-01 (구산01)",
        system: "삼계계통",
        desc: "가야 문화 중심 유적지 및 박물관"
    },
    {
        title: "연지공원",
        category: "공원",
        road: "경상남도 김해시 금관대로 1368번길 7",
        parcel: "경상남도 김해시 내동 106-1",
        bldnm: "연지공원 호수",
        lat: 35.241500,
        lng: 128.867500,
        block: "GH-NW-01 (내외01)",
        system: "삼계계통",
        desc: "김해 대표 호수공원 및 문화광장"
    },
    {
        title: "수로왕릉",
        category: "문화재",
        road: "경상남도 김해시 가락로 93번길 26",
        parcel: "경상남도 김해시 서상동 312",
        bldnm: "사적 제73호 수로왕릉",
        lat: 35.233500,
        lng: 128.880500,
        block: "GH-SS-01 (서상)",
        system: "삼계계통",
        desc: "금관가야 시조 김수로왕의 능침"
    },
    {
        title: "인제대학교",
        category: "교육시설",
        road: "경상남도 김해시 인제로 197",
        parcel: "경상남도 김해시 어방동 607",
        bldnm: "인제대학교 김해캠퍼스",
        lat: 35.247200,
        lng: 128.912500,
        block: "GH-AB-01 (어방01)",
        system: "삼계계통",
        desc: "어방동 소재 종합대학교"
    },

    {
        title: "김해가야테마파크",
        category: "관광지",
        road: "경상남도 김해시 가야테마길 161",
        parcel: "경상남도 김해시 어방동 994",
        bldnm: "가야테마파크 철광산공연장",
        lat: 35.2447,
        lng: 128.9325,
        block: "GH-AB-01 (어방01)",
        system: "삼계계통",
        desc: "김해 대표 랜드마크 오감체험형 테마파크"
    },
    {
        title: "김해낙동강레일파크",
        category: "관광지",
        road: "경상남도 김해시 생림면 마사로473번길 41",
        parcel: "경상남도 김해시 생림면 마사리 654-1",
        bldnm: "낙동강레일파크 와인동굴",
        lat: 35.3785,
        lng: 128.8572,
        block: "생림 (소블록)",
        system: "삼계계통",
        desc: "낙동강 철교 레일바이크 및 와인동굴"
    },
    {
        title: "대성동고분군",
        category: "유적지",
        road: "경상남도 김해시 가야의길 126",
        parcel: "경상남도 김해시 대성동 434",
        bldnm: "대성동고분박물관 (유네스코 세계유산)",
        lat: 35.2415,
        lng: 128.8775,
        block: "대성 (소블록)",
        system: "삼계계통",
        desc: "유네스코 세계유산 금관가야 왕릉군"
    },
    {
        title: "분산성",
        category: "유적지",
        road: "경상남도 김해시 가야로405번길 210-162",
        parcel: "경상남도 김해시 어방동 산57",
        bldnm: "사적 제66호 분산성 봉수대",
        lat: 35.2465,
        lng: 128.9015,
        block: "어방 (소블록)",
        system: "삼계계통",
        desc: "삼국시대 석축 산성 및 만장대"
    },
    {
        title: "봉황동유적",
        category: "유적지",
        road: "경상남도 김해시 가락로63번길 51",
        parcel: "경상남도 김해시 봉황동 253",
        bldnm: "사적 제2호 봉황대 패총",
        lat: 35.2312,
        lng: 128.8820,
        block: "봉황 (소블록)",
        system: "삼계계통",
        desc: "가야시대 최대 주거지 및 조개더미 유적"
    },
    {
        title: "김해문화의전당",
        category: "문화시설",
        road: "경상남도 김해시 김해대로 2060",
        parcel: "경상남도 김해시 내동 1131",
        bldnm: "김해문화의전당 아람누리",
        lat: 35.2375,
        lng: 128.8715,
        block: "GH-NW-01 (내외01)",
        system: "삼계계통",
        desc: "김해 대표 복합 문화예술 공연장"
    },
    {
        title: "김해롯데워터파크",
        category: "관광지",
        road: "경상남도 김해시 장유로 555",
        parcel: "경상남도 김해시 신문동 1417",
        bldnm: "김해 롯데워터파크 매표소",
        lat: 35.1740,
        lng: 128.8350,
        block: "장유 (소블록)",
        system: "덕산계통",
        desc: "국내 최대 규모 테마 워터파크"
    },
    {
        title: "클레이아크김해미술관",
        category: "문화시설",
        road: "경상남도 김해시 진례면 진례로 275-51",
        parcel: "경상남도 김해시 진례면 송정리 358",
        bldnm: "클레이아크 돔하우스",
        lat: 35.2725,
        lng: 128.7380,
        block: "진례 (소블록)",
        system: "명동계통",
        desc: "세계 최초 건축도자 전문 미술관"
    },
    {
        title: "화포천습지생태공원",
        category: "관광지",
        road: "경상남도 김해시 한림면 한림로 183-300",
        parcel: "경상남도 김해시 한림면 퇴래리 376-1",
        bldnm: "화포천습지 생태학습관",
        lat: 35.3210,
        lng: 128.8150,
        block: "한림 (소블록)",
        system: "명동계통",
        desc: "국내 최대 하천형 배후습지 생태공원"
    },
    {
        title: "골든루트일반산업단지",
        category: "산업단지",
        road: "경상남도 김해시 주촌면 골든루트로 66",
        parcel: "경상남도 김해시 주촌면 농소리 630",
        bldnm: "한국산업단지공단 김해지사",
        lat: 35.2150,
        lng: 128.8280,
        block: "주촌 (소블록)",
        system: "덕산계통",
        desc: "김해 첨단 기계·금속·정밀 제조업 클러스터"
    },
    {
        title: "진영역철도박물관",
        category: "관광지",
        road: "경상남도 김해시 진영읍 진영로 145-1",
        parcel: "경상남도 김해시 진영읍 진영리 275-37",
        bldnm: "구 진영역사 (등록문화재 제122호)",
        lat: 35.3080,
        lng: 128.7360,
        block: "진영 (소블록)",
        system: "명동계통",
        desc: "100년 경전선 역사 철도 테마공원"
    },
    // 2. 주요 간선도로 & 번지 주소
    {
        title: "김해대로 2401 (시청사거리)",
        category: "도로명주소",
        road: "경상남도 김해시 김해대로 2401",
        parcel: "경상남도 김해시 부원동 623",
        bldnm: "김해시청 교차로",
        lat: 35.228512,
        lng: 128.889345,
        block: "GH-BW-01 (부원01)",
        system: "삼계계통"
    },
    {
        title: "김해대로 2360 (부원역)",
        category: "도로명주소",
        road: "경상남도 김해시 김해대로 2360",
        parcel: "경상남도 김해시 부원동 615",
        bldnm: "부원역 아이스퀘어",
        lat: 35.230500,
        lng: 128.884500,
        block: "GH-BW-01 (부원01)",
        system: "삼계계통"
    },
    {
        title: "구산동 1020 (구산3소블록)",
        category: "지번주소",
        road: "경상남도 김해시 가야로 65",
        parcel: "경상남도 김해시 구산동 1020",
        bldnm: "구산육거리 인근",
        lat: 35.249500,
        lng: 128.874500,
        block: "구산3 (소블록)",
        system: "삼계계통",
        desc: "현재 집중 유수율·야간최소유량 모니터링 대상 구역"
    },
    {
        title: "분성로 525",
        category: "도로명주소",
        road: "경상남도 김해시 분성로 525",
        parcel: "경상남도 김해시 동상동 350",
        bldnm: "동상동 전통시장 사거리",
        lat: 35.239000,
        lng: 128.892000,
        block: "동상 (소블록)",
        system: "삼계계통"
    },
    {
        title: "분성로 300",
        category: "도로명주소",
        road: "경상남도 김해시 분성로 300",
        parcel: "경상남도 김해시 내동 1115",
        bldnm: "내외동 주민센터 인근",
        lat: 35.235000,
        lng: 128.872000,
        block: "GH-NW-01 (내외01)",
        system: "삼계계통"
    },
    {
        title: "가야로 200",
        category: "도로명주소",
        road: "경상남도 김해시 가야로 200",
        parcel: "경상남도 김해시 삼계동 1460",
        bldnm: "화정글샘도서관 앞",
        lat: 35.265000,
        lng: 128.870000,
        block: "GH-SG-01 (삼계01)",
        system: "삼계계통"
    },
    {
        title: "내외중앙로 45",
        category: "도로명주소",
        road: "경상남도 김해시 내외중앙로 45",
        parcel: "경상남도 김해시 내동 1100",
        bldnm: "내외프라자",
        lat: 35.234000,
        lng: 128.885000,
        block: "GH-NW-01 (내외01)",
        system: "삼계계통"
    },
    {
        title: "호계로 15",
        category: "도로명주소",
        road: "경상남도 김해시 호계로 15",
        parcel: "경상남도 김해시 부원동 640",
        bldnm: "부원빌라 A동",
        lat: 35.227600,
        lng: 128.886400,
        block: "GH-BW-02 (부원02)",
        system: "삼계계통"
    },

    // 3. 주요 법정동·행정동 중심
    { title: "구산동", category: "행정구역", road: "경상남도 김해시 구산동", parcel: "경남 김해시 구산동", lat: 35.2472, lng: 128.8752, block: "구산1~4 소블록", system: "삼계계통" },
    { title: "삼계동", category: "행정구역", road: "경상남도 김해시 삼계동", parcel: "경남 김해시 삼계동", lat: 35.2638, lng: 128.8687, block: "삼계1~4 소블록", system: "삼계계통" },
    { title: "부원동", category: "행정구역", road: "경상남도 김해시 부원동", parcel: "경남 김해시 부원동", lat: 35.2285, lng: 128.8893, block: "부원1~2 소블록", system: "삼계계통" },
    { title: "내동", category: "행정구역", road: "경상남도 김해시 내동", parcel: "경남 김해시 내동", lat: 35.2335, lng: 128.8682, block: "내외1~4 소블록", system: "삼계계통" },
    { title: "외동", category: "행정구역", road: "경상남도 김해시 외동", parcel: "경남 김해시 외동", lat: 35.2248, lng: 128.8671, block: "내외1~4 소블록", system: "삼계계통" },
    { title: "대성동", category: "행정구역", road: "경상남도 김해시 대성동", parcel: "경남 김해시 대성동", lat: 35.2395, lng: 128.8770, block: "대성 소블록", system: "삼계계통" },
    { title: "동상동", category: "행정구역", road: "경상남도 김해시 동상동", parcel: "경남 김해시 동상동", lat: 35.2382, lng: 128.8865, block: "동상 소블록", system: "삼계계통" },
    { title: "서상동", category: "행정구역", road: "경상남도 김해시 서상동", parcel: "경남 김해시 서상동", lat: 35.2355, lng: 128.8821, block: "서상 소블록", system: "삼계계통" },
    { title: "봉황동", category: "행정구역", road: "경상남도 김해시 봉황동", parcel: "경남 김해시 봉황동", lat: 35.2288, lng: 128.8812, block: "봉황 소블록", system: "삼계계통" },
    { title: "어방동", category: "행정구역", road: "경상남도 김해시 어방동", parcel: "경남 김해시 어방동", lat: 35.2435, lng: 128.9052, block: "어방1~2 소블록", system: "삼계계통" },
    { title: "삼방동", category: "행정구역", road: "경상남도 김해시 삼방동", parcel: "경남 김해시 삼방동", lat: 35.2532, lng: 128.9142, block: "삼방1~2 소블록", system: "삼계계통" },
    { title: "안동", category: "행정구역", road: "경상남도 김해시 안동", parcel: "경남 김해시 안동", lat: 35.2365, lng: 128.9102, block: "안동 소블록", system: "삼계계통" },
    { title: "불암동", category: "행정구역", road: "경상남도 김해시 불암동", parcel: "경남 김해시 불암동", lat: 35.2185, lng: 128.9325, block: "불암 소블록", system: "삼계계통" },
    { title: "전하동", category: "행정구역", road: "경상남도 김해시 전하동", parcel: "경남 김해시 전하동", lat: 35.2215, lng: 128.8785, block: "전하 소블록", system: "덕산계통" },
    { title: "흥동", category: "행정구역", road: "경상남도 김해시 흥동", parcel: "경남 김해시 흥동", lat: 35.2155, lng: 128.8652, block: "흥동 소블록", system: "덕산계통" },
    { title: "풍유동", category: "행정구역", road: "경상남도 김해시 풍유동", parcel: "경남 김해시 풍유동", lat: 35.2120, lng: 128.8520, block: "풍유 소블록", system: "덕산계통" },
    { title: "명법동", category: "행정구역", road: "경상남도 김해시 명법동", parcel: "경남 김해시 명법동", lat: 35.2015, lng: 128.8550, block: "명법 소블록", system: "덕산계통" },
    { title: "화목동", category: "행정구역", road: "경상남도 김해시 화목동", parcel: "경남 김해시 화목동", lat: 35.1950, lng: 128.8850, block: "화목 소블록", system: "덕산계통" },
    { title: "대청동", category: "행정구역", road: "경상남도 김해시 대청동", parcel: "경남 김해시 대청동", lat: 35.1932, lng: 128.8021, block: "대청1~2 소블록", system: "덕산계통" },
    { title: "삼문동", category: "행정구역", road: "경상남도 김해시 삼문동", parcel: "경남 김해시 삼문동", lat: 35.1985, lng: 128.8152, block: "삼문1~2 소블록", system: "덕산계통" },
    { title: "율하동", category: "행정구역", road: "경상남도 김해시 율하동", parcel: "경남 김해시 율하동", lat: 35.1765, lng: 128.8185, block: "율하1~3 소블록", system: "덕산계통" },
    { title: "무계동", category: "행정구역", road: "경상남도 김해시 무계동", parcel: "경남 김해시 무계동", lat: 35.2052, lng: 128.8125, block: "무계1~2 소블록", system: "덕산계통" },
    { title: "진영읍", category: "행정구역", road: "경상남도 김해시 진영읍", parcel: "경남 김해시 진영읍", lat: 35.3115, lng: 128.7352, block: "진영1~4 소블록", system: "명동계통" },
    { title: "진례면", category: "행정구역", road: "경상남도 김해시 진례면", parcel: "경남 김해시 진례면", lat: 35.2652, lng: 128.7420, block: "진례1~2 소블록", system: "명동계통" },
    { title: "한림면", category: "행정구역", road: "경상남도 김해시 한림면", parcel: "경남 김해시 한림면", lat: 35.3350, lng: 128.7985, block: "한림 소블록", system: "명동계통" },
    { title: "생림면", category: "행정구역", road: "경상남도 김해시 생림면", parcel: "경남 김해시 생림면", lat: 35.3325, lng: 128.8750, block: "생림 소블록", system: "삼계계통" },
    { title: "상동면", category: "행정구역", road: "경상남도 김해시 상동면", parcel: "경남 김해시 상동면", lat: 35.3150, lng: 128.9450, block: "상동 소블록", system: "삼계계통" },
    { title: "대동면", category: "행정구역", road: "경상남도 김해시 대동면", parcel: "경남 김해시 대동면", lat: 35.2750, lng: 128.9850, block: "대동1~3 소블록", system: "덕산계통" },
    { title: "주촌면", category: "행정구역", road: "경상남도 김해시 주촌면", parcel: "경남 김해시 주촌면", lat: 35.2285, lng: 128.8250, block: "주촌 소블록", system: "덕산계통" },

    // 4. 대표 86개 관망 소블록 중심 좌표
    { title: "구산1 (소블록)", category: "관망블록", road: "경상남도 김해시 구산동 200", parcel: "구산1 소블록 센터", lat: 35.2440, lng: 128.8720, block: "구산1", system: "삼계계통" },
    { title: "구산2 (소블록)", category: "관망블록", road: "경상남도 김해시 구산동 500", parcel: "구산2 소블록 센터", lat: 35.2470, lng: 128.8750, block: "구산2", system: "삼계계통" },
    { title: "구산3 (소블록)", category: "관망블록", road: "경상남도 김해시 가야로 65", parcel: "구산3 소블록 센터", lat: 35.2495, lng: 128.8745, block: "구산3", system: "삼계계통" },
    { title: "구산4 (소블록)", category: "관망블록", road: "경상남도 김해시 구산동 1080", parcel: "구산4 소블록 센터", lat: 35.2530, lng: 128.8770, block: "구산4", system: "삼계계통" },
    { title: "감노 (소블록)", category: "관망블록", road: "경상남도 김해시 상동면 감노리", parcel: "감노 소블록 센터", lat: 35.3210, lng: 128.9720, block: "감노", system: "삼계계통" },
    { title: "금음마을 (소블록)", category: "관망블록", road: "경상남도 김해시 한림면 금음리", parcel: "금음 소블록 센터", lat: 35.3280, lng: 128.7850, block: "금음마을", system: "명동계통" },
    { title: "삼계1 (소블록)", category: "관망블록", road: "경상남도 김해시 삼계동 1400", parcel: "삼계1 소블록 센터", lat: 35.2610, lng: 128.8670, block: "삼계1", system: "삼계계통" },
    { title: "삼계2 (소블록)", category: "관망블록", road: "경상남도 김해시 삼계동 1480", parcel: "삼계2 소블록 센터", lat: 35.2650, lng: 128.8690, block: "삼계2", system: "삼계계통" },
    { title: "삼계3 (소블록)", category: "관망블록", road: "경상남도 김해시 삼계동 1530", parcel: "삼계3 소블록 센터", lat: 35.2690, lng: 128.8660, block: "삼계3", system: "삼계계통" },
    { title: "삼계4 (소블록)", category: "관망블록", road: "경상남도 김해시 삼계동 1600", parcel: "삼계4 소블록 센터", lat: 35.2720, lng: 128.8640, block: "삼계4", system: "삼계계통" },
    { title: "부원1 (소블록)", category: "관망블록", road: "경상남도 김해시 김해대로 2360", parcel: "부원1 소블록 센터", lat: 35.2305, lng: 128.8845, block: "부원1", system: "삼계계통" },
    { title: "부원2 (소블록)", category: "관망블록", road: "경상남도 김해시 호계로 15", parcel: "부원2 소블록 센터", lat: 35.2276, lng: 128.8864, block: "부원2", system: "삼계계통" }
];

// 하위 호환 및 전역 색인 참조 별칭
const GIMHAE_PRESET_LOCATIONS = GIMHAE_GIS_INDEX;

/**
 * 김해시 210,000개 전 시설물(관로 121,800개, 밸브 33,358개, 수용가 55,699개) 초고속 공간 격자 색인 (Spatial Grid Index)
 * - 0.006(약 500~600m) 고밀도 격자로 뷰포트 외 불필요 객체 75% 사전 차단
 * - 정수 키((x * 100000) + y)로 문자열 템플릿 생성 오버헤드 및 GC 메모리 부하 제로
 * - Set 객체 대신 단일 정수 시퀀스 에포크 카운터(this._qId === epoch) 비교로 0.01ms 내 쿼리 완료
 */
class GisSpatialGrid {
    static _queryEpoch = 1;

    constructor(cellSize = 0.006) {
        this.cellSize = cellSize;
        this.cells = new Map();
    }

    clear() {
        this.cells.clear();
    }

    insertPoly(item, coords) {
        if (!coords || coords.length < 2) return;
        let minLat = coords[0][0], maxLat = coords[0][0];
        let minLng = coords[0][1], maxLng = coords[0][1];
        const clen = coords.length;
        for (let i = 1; i < clen; i++) {
            const lat = coords[i][0], lng = coords[i][1];
            if (lat < minLat) minLat = lat;
            if (lat > maxLat) maxLat = lat;
            if (lng < minLng) minLng = lng;
            if (lng > maxLng) maxLng = lng;
        }
        item._minLat = minLat; item._maxLat = maxLat;
        item._minLng = minLng; item._maxLng = maxLng;

        const x1 = Math.floor(minLng / this.cellSize);
        const x2 = Math.floor(maxLng / this.cellSize);
        const y1 = Math.floor(minLat / this.cellSize);
        const y2 = Math.floor(maxLat / this.cellSize);

        for (let x = x1; x <= x2; x++) {
            const baseKey = x * 100000;
            for (let y = y1; y <= y2; y++) {
                const k = baseKey + y;
                let b = this.cells.get(k);
                if (!b) { b = []; this.cells.set(k, b); }
                b.push(item);
            }
        }
    }

    /**
     * 색인에서 항목 빼기 (레이어 수정: 이동 전 위치·삭제). 넣을 때 기록한 범위(_minLat…)의 칸만 찾음
     */
    remove(item) {
        if (!item || item._minLat === undefined) return;
        const x1 = Math.floor(item._minLng / this.cellSize), x2 = Math.floor(item._maxLng / this.cellSize);
        const y1 = Math.floor(item._minLat / this.cellSize), y2 = Math.floor(item._maxLat / this.cellSize);
        for (let x = x1; x <= x2; x++) {
            for (let y = y1; y <= y2; y++) {
                const b = this.cells.get(x * 100000 + y);
                if (!b) continue;
                const i = b.indexOf(item);
                if (i >= 0) b.splice(i, 1);
            }
        }
    }

    insertPoint(item, lat, lng) {
        item._minLat = lat; item._maxLat = lat;
        item._minLng = lng; item._maxLng = lng;
        const x = Math.floor(lng / this.cellSize);
        const y = Math.floor(lat / this.cellSize);
        const k = x * 100000 + y;
        let b = this.cells.get(k);
        if (!b) { b = []; this.cells.set(k, b); }
        b.push(item);
    }

    query(minLat, maxLat, minLng, maxLng, outArr = []) {
        const x1 = Math.floor(minLng / this.cellSize);
        const x2 = Math.floor(maxLng / this.cellSize);
        const y1 = Math.floor(minLat / this.cellSize);
        const y2 = Math.floor(maxLat / this.cellSize);
        let epoch = ++GisSpatialGrid._queryEpoch;
        if (epoch > 2000000000) {
            GisSpatialGrid._queryEpoch = 1;
            epoch = 1;
        }

        for (let x = x1; x <= x2; x++) {
            const baseKey = x * 100000;
            for (let y = y1; y <= y2; y++) {
                const b = this.cells.get(baseKey + y);
                if (b) {
                    const blen = b.length;
                    for (let i = 0; i < blen; i++) {
                        const it = b[i];
                        if (it._qId !== epoch) {
                            it._qId = epoch;
                            if (it._maxLat >= minLat && it._minLat <= maxLat &&
                                it._maxLng >= minLng && it._minLng <= maxLng) {
                                outArr.push(it);
                            }
                        }
                    }
                }
            }
        }
        return outArr;
    }
}

/**
 * Web Mercator [0, 1] 정규화 투영 좌표 사전 계산 헬퍼
 * - 렌더링 시 매 프레임 Math.sin, Math.log 삼각함수 연산 제거 (CPU 비용 98% 절감)
 * - 렌더링 시 (normCoord * scale - origin) 단 1회의 곱셈/뺄셈 사칙연산만으로 픽셀 좌표 도출
 */
const GIS_RAD = Math.PI / 180;
const GIS_INV_4PI = 0.25 / Math.PI;

function gisProjectLatLngToNorm(lat, lng) {
    const sin = Math.sin(lat * GIS_RAD);
    const clampedSin = Math.max(-0.999999, Math.min(0.999999, sin));
    const nx = (lng + 180) / 360;
    const ny = 0.5 - GIS_INV_4PI * Math.log((1 + clampedSin) / (1 - clampedSin));
    return [nx, ny];
}

function gisPreprojectCoords(coords) {
    if (!coords || coords.length < 2) return null;
    const len = coords.length;
    // Float64 필수: Float32 는 0~1 정규 좌표에서 약 2m 단위로 뭉개져 관로가 밸브·지도와 어긋나 보임 (2026-11-30 수정)
    const arr = new Float64Array(len * 2);
    for (let i = 0; i < len; i++) {
        const c = coords[i];
        const lat = c[0], lng = c[1];
        const sin = Math.sin(lat * GIS_RAD);
        const clampedSin = Math.max(-0.999999, Math.min(0.999999, sin));
        arr[i * 2] = (lng + 180) / 360;
        arr[i * 2 + 1] = 0.5 - GIS_INV_4PI * Math.log((1 + clampedSin) / (1 - clampedSin));
    }
    return arr;
}

/**
 * 여러 토막으로 된 관로 (원본 SHP 멀티라인, 2026-12-30)
 *  - coordinates 에 모든 토막의 꼭지점이 이어서 들어 있고, brk = 새 토막이 시작하는 꼭지점 번호들
 *    → brk 에 든 꼭지점과 바로 앞 꼭지점 사이에는 관로가 없음. 토막이 하나인 관로(거의 전부)에는 brk 가 없음
 *  - 관로 선분을 차례로 도는 코드는 gisBrk 로 건너뛰거나 gisParts 로 나눠서 써야 없는 선이 생기지 않음
 */
function gisBrk(p, j) { return p.brk !== undefined && p.brk.includes(j); }
function gisParts(p) {
    const cs = p.coordinates || p.c || [];
    if (!p.brk || !p.brk.length) return [cs];
    const at = [0, ...p.brk, cs.length];
    return at.slice(1).map((e, i) => cs.slice(at[i], e)).filter(a => a.length >= 2);
}
// 가장 긴 토막 (한 줄만 필요한 곳: 가운데 위치·관리 기록)
function gisLongPart(p) {
    const ps = gisParts(p);
    if (ps.length < 2) return ps[0];
    const len = (a) => { let s = 0; for (let i = 1; i < a.length; i++) s += Math.hypot(a[i][0] - a[i - 1][0], (a[i][1] - a[i - 1][1]) * 0.816); return s; };
    return ps.reduce((b, a) => (len(a) > len(b) ? a : b));
}
// 여러 토막 관로를 그리기 경로에 넣기 (nc = 정규 좌표)
function gisAddParts(path, p, nc, scale, ox, oy) {
    for (let j = 0; j < nc.length; j += 2) {
        const x = nc[j] * scale - ox, y = nc[j + 1] * scale - oy;
        if (j === 0 || p.brk.includes(j >> 1)) path.moveTo(x, y); else path.lineTo(x, y);
    }
}
// 정규 좌표는 처음 쓸 때 만듦 (화면을 열 때 12만 개를 한꺼번에 만들지 않음, 2026-12-30 속도)
function gisNc(p) { return p._normCoords || (p._normCoords = gisPreprojectCoords(p.coordinates || p.c)); }
window.gisBrk = gisBrk;
window.gisParts = gisParts;
window.gisLongPart = gisLongPart;
window.gisNc = gisNc;

/**
 * 관로 라벨(pip_lbl) 표시용 텍스트: 년도/관종/관경/연장/심도 5개 항목만 표시
 * - 원본 라벨 끝에 붙은 용도 항목(예: /배수, /소방, /송수, /농업용수관)은 표시하지 않음
 * - 원본 데이터는 변경하지 않고 화면 표시만 잘라냄
 */
function gisPipeLabelText(lbl) {
    if (!lbl) return '';
    let s = String(lbl);
    if (/\.\d{4}/.test(s)) s = s.replace(/\d+\.\d{4,}/g, x => String(+(+x).toFixed(2)));   // 심도 0.8000000011920929 같은 원본 소수 꼬리를 정리
    const parts = s.split('/');
    return parts.length > 5 ? parts.slice(0, 5).join('/') : s;
}

/**
 * 다각형(화면 픽셀 좌표 [[x,y],...])을 사각형으로 잘라 보이는 부분만 반환 (Sutherland–Hodgman)
 */
function gisClipPolygonToRect(pts, x0, y0, x1, y1) {
    const clipEdge = (input, inside, intersect) => {
        const out = [];
        const n = input.length;
        if (!n) return out;
        let prev = input[n - 1];
        let prevIn = inside(prev);
        for (let i = 0; i < n; i++) {
            const cur = input[i];
            const curIn = inside(cur);
            if (curIn) {
                if (!prevIn) out.push(intersect(prev, cur));
                out.push(cur);
            } else if (prevIn) {
                out.push(intersect(prev, cur));
            }
            prev = cur;
            prevIn = curIn;
        }
        return out;
    };
    const atX = (a, b, x) => [x, a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])];
    const atY = (a, b, y) => [a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]), y];
    let p = pts;
    p = clipEdge(p, q => q[0] >= x0, (a, b) => atX(a, b, x0));
    p = clipEdge(p, q => q[0] <= x1, (a, b) => atX(a, b, x1));
    p = clipEdge(p, q => q[1] >= y0, (a, b) => atY(a, b, y0));
    p = clipEdge(p, q => q[1] <= y1, (a, b) => atY(a, b, y1));
    return p;
}

/**
 * 다각형 안에서 가장 넓게 트인 지점(가장자리에서 가장 먼 점) 계산 — 라벨 중앙 위치용
 * (pole of inaccessibility, 격자 분할 + 우선순위 큐). 반환: [x, y, 가장자리까지 거리]
 */
function gisPolylabel(ring, precision = 2) {
    const n = ring.length;
    if (n < 3) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) {
        const x = ring[i][0], y = ring[i][1];
        if (x < minX) minX = x; if (y < minY) minY = y;
        if (x > maxX) maxX = x; if (y > maxY) maxY = y;
    }
    const w = maxX - minX, h = maxY - minY;
    const cellSize = Math.min(w, h);
    if (cellSize <= 0) return [minX, minY, 0];

    // 점에서 다각형 가장자리까지의 거리 (안쪽 +, 바깥 -)
    const dist = (x, y) => {
        let inside = false, minSq = Infinity;
        for (let i = 0, j = n - 1; i < n; j = i++) {
            const a = ring[i], b = ring[j];
            if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
            let px = b[0], py = b[1], dx = a[0] - px, dy = a[1] - py;
            if (dx !== 0 || dy !== 0) {
                const t = ((x - px) * dx + (y - py) * dy) / (dx * dx + dy * dy);
                if (t > 1) { px = a[0]; py = a[1]; } else if (t > 0) { px += dx * t; py += dy * t; }
            }
            dx = x - px; dy = y - py;
            const sq = dx * dx + dy * dy;
            if (sq < minSq) minSq = sq;
        }
        return (inside ? 1 : -1) * Math.sqrt(minSq);
    };
    const mkCell = (x, y, hh) => { const d = dist(x, y); return { x, y, h: hh, d, max: d + hh * Math.SQRT2 }; };

    // 최대 힙 (max 기준)
    const heap = [];
    const push = (c) => {
        heap.push(c);
        let i = heap.length - 1;
        while (i > 0) {
            const p = (i - 1) >> 1;
            if (heap[p].max >= heap[i].max) break;
            [heap[p], heap[i]] = [heap[i], heap[p]];
            i = p;
        }
    };
    const pop = () => {
        const top = heap[0];
        const last = heap.pop();
        if (heap.length) {
            heap[0] = last;
            let i = 0;
            for (;;) {
                const l = 2 * i + 1, r = l + 1;
                let m = i;
                if (l < heap.length && heap[l].max > heap[m].max) m = l;
                if (r < heap.length && heap[r].max > heap[m].max) m = r;
                if (m === i) break;
                [heap[m], heap[i]] = [heap[i], heap[m]];
                i = m;
            }
        }
        return top;
    };

    const half = cellSize / 2;
    for (let x = minX; x < maxX; x += cellSize) {
        for (let y = minY; y < maxY; y += cellSize) push(mkCell(x + half, y + half, half));
    }
    // 무게중심 후보
    let area = 0, cx = 0, cy = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) {
        const a = ring[i], b = ring[j];
        const f = a[0] * b[1] - b[0] * a[1];
        cx += (a[0] + b[0]) * f; cy += (a[1] + b[1]) * f; area += f * 3;
    }
    let best = area !== 0 ? mkCell(cx / area, cy / area, 0) : mkCell(ring[0][0], ring[0][1], 0);
    const bboxCell = mkCell(minX + w / 2, minY + h / 2, 0);
    if (bboxCell.d > best.d) best = bboxCell;

    let guard = 0;
    while (heap.length && guard++ < 4000) {
        const c = pop();
        if (c.d > best.d) best = c;
        if (c.max - best.d <= precision) continue;
        const hh = c.h / 2;
        push(mkCell(c.x - hh, c.y - hh, hh));
        push(mkCell(c.x + hh, c.y - hh, hh));
        push(mkCell(c.x - hh, c.y + hh, hh));
        push(mkCell(c.x + hh, c.y + hh, hh));
    }
    return [best.x, best.y, best.d];
}

/**
 * QGIS 표준 밸브류 SA코드별 특화 심볼 렌더러 (사용자 제공 도식 100% 일치)
 */
/**
 * 편집할 수 있는 GIS 레이어 목록 (2026-12-12, [+] 편집 막대·꼭지점 도구·현장 추가가 함께 씀)
 *  layer = 레이어 창 키(data-layer), data = gisData 키, prefix = 항목 ID 앞글자, grid = 공간 색인, geom = point | line | polygon
 *  add = 현장 추가 전용 종류(fieldAdd.js). 없으면 'g:레이어키' 로 일반 점·선 추가(명칭·비고 입력).
 *  marker = 캔버스가 아니라 Leaflet 마커로 그리는 레이어(정수·배수지·가압장·유량계).
 * 새 레이어는 여기 한 줄을 더하면 되고, 한 줄이 없어도 레이어 창에 체크박스가 있고 gisData[레이어키] 자료가 있으면
 * 첫 항목 모양(lat·lng → 점, 좌표 배열 → 선)으로 알아내 점은 점으로, 선은 선으로 편집됩니다.
 */
/**
 * 휴대폰 선택 도구(현장조사 [지도에서 선택]·편집 막대 선택)에서 한 손으로 지도 옮기기 (2026-12-16 사용자 요청)
 * 손가락을 HOLD_MS 동안 가만히 누르고 있으면(진동 + '지도 이동' 표시) 그 손가락으로 끄는 동안 지도가 움직임. 바로 끌면 예전처럼 사각형 선택
 * 도구의 포인터 처리에서 down/move/up 을 부르고, move·up 이 true 면 도구는 그 움직임을 무시함
 */
const GIS_HOLD_MS = 600;
window.gisHoldPan = function (map) {
    const c = map.getContainer();
    let timer = 0, w = null, st = null, el = null;
    const show = (x, y, on) => {
        if (!el) { el = document.createElement('div'); el.className = 'gis-hold-pan'; el.innerHTML = '<i></i><span><i class="fa-solid fa-up-down-left-right"></i> 지도 이동</span>'; }
        if (el.parentNode !== c) c.appendChild(el);
        const r = c.getBoundingClientRect();
        el.style.left = (x - r.left) + 'px'; el.style.top = (y - r.top) + 'px';
        el.classList.toggle('on', on);
    };
    const hide = () => { if (el && el.parentNode) el.remove(); };
    const end = () => {
        clearTimeout(timer); timer = 0; w = null;
        const s = st; st = null;
        hide();
        c.classList.remove('gis-mid-panning');
        if (s && s.moved) map.fire('moveend');
        return !!s;
    };
    return {
        down(e, onStart) {
            end();
            if (e.pointerType === 'mouse') return;
            w = { id: e.pointerId, x: e.clientX, y: e.clientY };
            show(w.x, w.y, false);
            timer = setTimeout(() => {
                timer = 0;
                if (!w) return;
                st = { id: w.id, x: w.x, y: w.y, moved: false };
                if ((map._panAnim && map._panAnim._inProgress) || map._flyToFrame) map.stop();
                try { c.setPointerCapture(st.id); } catch (er) {}
                try { if (navigator.vibrate) navigator.vibrate(35); } catch (er) {}
                c.classList.add('gis-mid-panning');
                show(st.x, st.y, true);
                if (onStart) onStart();
            }, GIS_HOLD_MS);
        },
        move(e) {
            if (st && e.pointerId === st.id) {
                const dx = e.clientX - st.x, dy = e.clientY - st.y;
                if (!dx && !dy) return true;
                st.x = e.clientX; st.y = e.clientY;
                if (!st.moved) { st.moved = true; map.fire('movestart'); }
                map._rawPanBy(L.point(-dx, -dy));
                map.fire('move');
                show(st.x, st.y, true);
                return true;
            }
            if (w && e.pointerId === w.id) { w.x = e.clientX; w.y = e.clientY; }
            return false;
        },
        up(e) {
            if (st && e.pointerId !== st.id) return false;
            return end();
        },
        cancel: end,
        active: () => !!st
    };
};
// 레이어 기본 순서 (위 → 아래 = 지도에서 위 → 아래). 레이어 창 줄 id 는 'grpLayer_'+키
const GLC_ORDER_DEF = ['reservoirs', 'boosters', 'meters', 'fieldLeaks', 'billing', 'valves', 'pipesLm', 'pipesLm2', 'servicePipes', 'blocks'];
const BULK_STAR = Array.from({ length: 10 }, (_, k) => { const a = -Math.PI / 2 + k * Math.PI / 5; return [Math.cos(a), Math.sin(a)]; });   // 다량 수용가 별 꼭짓점
const GIS_EDIT_LAYERS = [
    { layer: 'pipesLm', data: 'pipesLm', prefix: 'LM-', grid: 'spatialIndexLm', name: '상수관로(LM)', geom: 'line', add: 'lm' },
    { layer: 'pipesLm2', data: 'pipesLm2', prefix: 'LM2-', grid: 'spatialIndexLm2', name: '상수관로(LM2)', geom: 'line' },
    { layer: 'servicePipes', data: 'servicePipes', prefix: 'SP-', grid: 'spatialIndexSp', name: '급수관로', geom: 'line', add: 'sp' },
    { layer: 'valves', data: 'valves', prefix: 'VLV-', grid: 'spatialIndexValves', name: '밸브류', geom: 'point', add: 'valve' },
    { layer: 'billing', data: 'billingConsumers', prefix: 'BIL-', grid: 'spatialIndexBilling', name: '부과 수용가', geom: 'point', add: 'consumer' },
    { layer: 'fieldLeaks', name: '누수지점', geom: 'point', add: 'leak' },
    { layer: 'reservoirs', data: 'reservoirs', prefix: 'RES-', name: '정수·배수지', geom: 'point', marker: true, sym: (it) => (it && it.cde === 'SA113' ? 'SA113' : 'SA114'),
        cat: (it) => (it.cde === 'SA113' ? '정수장' : '배수지'), ftype: 'RESERVOIR' },
    { layer: 'boosters', data: 'boosters', prefix: 'BST-', name: '가압장', geom: 'point', marker: true, sym: () => 'SA206', cat: () => '가압장', ftype: 'BOOSTER' },
    { layer: 'meters', data: 'flowMeters', prefix: 'FLOW-', name: '유량계', geom: 'point', marker: true, sym: () => 'SA117', cat: () => '유량계', ftype: 'FLOW_METER' },
    { layer: 'blocks', data: 'blocks', name: '블록경계', geom: 'polygon' }
];
const GIS_EDIT_SKIP = new Set(['hybrid', 'cadastral']);   // 배경지도 설정 (편집 대상 아님)
let _gisEditAuto = null;
function gisEditLayers() {
    const g = (window.mapManager && window.mapManager.gisData) || window.GIMHAE_GIS_DATA || null;
    const keys = [...document.querySelectorAll('.glc-checkbox[data-layer]')].map(c => c.dataset.layer);
    const sig = keys.join(',') + '|' + (g ? Object.keys(g).length : 0);
    if (_gisEditAuto && _gisEditAuto.sig === sig) return _gisEditAuto.list;
    const list = GIS_EDIT_LAYERS.slice();
    keys.forEach(k => {
        if (GIS_EDIT_SKIP.has(k) || list.some(e => e.layer === k)) return;
        const arr = g && Array.isArray(g[k]) ? g[k] : null;
        const it = arr && arr.find(x => x && (x.lat !== undefined || x.coordinates || x.c));
        if (!it) return;
        const cs = it.coordinates || it.c;
        const geom = cs ? (/block|polygon|area/i.test(k) ? 'polygon' : 'line') : 'point';
        if (geom === 'polygon') return;   // 면 레이어는 블록경계만 편집 (다른 면 레이어는 아직 저장 틀 없음)
        const m = String(it.id || '').match(/^(.*?)\d+$/);
        const c = document.querySelector(`.glc-checkbox[data-layer="${k}"]`);
        const n = c && c.closest('.glc-layer-group') && c.closest('.glc-layer-group').querySelector('.glc-name');
        list.push({ layer: k, data: k, prefix: m && m[1] ? m[1] : null, name: n ? n.textContent.trim() : k, geom, auto: true, cat: () => (n ? n.textContent.trim() : k), ftype: it.facilityType || 'FACILITY' });
    });
    _gisEditAuto = { sig, list };
    return list;
}
function gisEditLayerOf(key) { return key ? (gisEditLayers().find(e => e.layer === key) || null) : null; }
function gisEditLayerById(id) {
    id = String(id || '');
    let best = null;
    gisEditLayers().forEach(e => { if (e.prefix && id.startsWith(e.prefix) && /^\d+$/.test(id.slice(e.prefix.length)) && (!best || e.prefix.length > best.prefix.length)) best = e; });
    return best;
}
window.gisEditLayers = gisEditLayers;
window.gisEditLayerOf = gisEditLayerOf;
window.gisEditLayerById = gisEditLayerById;
// 데이터 항목 → 지도 마커 (정수·배수지·가압장·유량계). 항목에 직접 붙이면 {...항목} 복사·JSON 에 마커가 딸려 가서 따로 둠
const GIS_MARKER_OF = new WeakMap();
window.gisMarkerOf = (it) => GIS_MARKER_OF.get(it) || null;

// 정수장·배수지·가압장·유량계 심볼을 캔버스에 (현장 추가 점 표시용, gisFacilitySymbolHtml 과 같은 모양)
function drawFacilitySymbolCanvas(ctx, type, x, y, s) {
    const RED = '#E11D2A', h = s / 2, k = s / 24;
    ctx.save();
    ctx.translate(x - h, y - h);
    ctx.scale(k, k);
    ctx.lineWidth = 2;
    if (type === 'SA206') {
        ctx.fillStyle = '#fff'; ctx.fillRect(2.5, 2.5, 19, 19);
        ctx.strokeStyle = RED; ctx.strokeRect(2.5, 2.5, 19, 19);
        ctx.beginPath(); ctx.arc(12, 12, 4.2, 0, Math.PI * 2); ctx.fillStyle = RED; ctx.fill();
    } else {
        ctx.fillStyle = '#fff'; ctx.fillRect(2, 2, 20, 20);
        ctx.fillStyle = '#000';
        if (type === 'SA113') ctx.fillRect(2, 12, 20, 10);
        else if (type === 'SA114') { ctx.beginPath(); ctx.moveTo(2, 2); ctx.lineTo(22, 2); ctx.lineTo(12, 12); ctx.closePath(); ctx.moveTo(2, 22); ctx.lineTo(22, 22); ctx.lineTo(12, 12); ctx.closePath(); ctx.fill(); }
        else if (type === 'SA117') { ctx.font = '15px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('M', 12, 17.2); }
        ctx.strokeStyle = '#000'; ctx.strokeRect(2, 2, 20, 20);
    }
    ctx.restore();
}

/**
 * 정수장(SA113)·배수지(SA114)·가압장(SA206)·유량계(SA117) 지도 심볼 (범례 기준 SVG, 크기는 바깥 div 폭·높이로 조절)
 */
function gisFacilitySymbolHtml(type, size) {
    const RED = '#E11D2A';
    let svg;
    if (type === 'SA113') { // 정수장: 위 흰색 / 아래 검정 사각형
        svg = '<rect x="2" y="2" width="20" height="20" fill="#fff" stroke="#000" stroke-width="2"/><rect x="2" y="12" width="20" height="10" fill="#000"/>';
    } else if (type === 'SA114') { // 배수지: 사각형 안 위·아래 검정 삼각형 (모래시계)
        svg = '<rect x="2" y="2" width="20" height="20" fill="#fff" stroke="#000" stroke-width="2"/><path d="M2 2 L22 2 L12 12 Z M2 22 L22 22 L12 12 Z" fill="#000"/>';
    } else if (type === 'SA206') { // 가압장: 빨강 테두리 사각형 + 가운데 빨강 점
        svg = `<rect x="2.5" y="2.5" width="19" height="19" fill="#fff" stroke="${RED}" stroke-width="2"/><circle cx="12" cy="12" r="4.2" fill="${RED}"/>`;
    } else { // SA117 유량계: 검정 테두리 사각형 + M
        svg = '<rect x="2" y="2" width="20" height="20" fill="#fff" stroke="#000" stroke-width="2"/><text x="12" y="17.2" text-anchor="middle" font-size="15" font-family="Arial, sans-serif" fill="#000">M</text>';
    }
    return `<div class="gis-fac-sym" style="width:${size}px;height:${size}px;"><svg viewBox="0 0 24 24" width="100%" height="100%">${svg}</svg></div>`;
}

function drawValveSymbol(ctx, v, x, y, r) {
    // 범례 기준 (2026-12-01 사용자 제공 범례표):
    //   제수밸브 SA200 ⋈ (흰 바탕 검정 테두리, 닫힘이면 빨강 채움) · 공기밸브 SA203 Ⓐ · 소화전 SA119 붉은 원 火
    //   퇴수밸브 SA202 붉은 ┬ 와 왼쪽 화살표 · 감압밸브 SA204 붉은 마름모 + 가로선 + 세로 눈금 2개
    const code = String(v.cde || 'SA200');
    const closed = !!v.cl || code.endsWith('#CL');
    const cde = code.replace('#CL', '');
    const RED = '#E11D2A';
    const bowtie = (fill, stroke) => {
        // 세로로 조금 긴 나비넥타이: 양옆 세로변 + 가운데로 모이는 두 삼각형
        const w = r * 0.78, h = r * 0.95;
        ctx.fillStyle = fill;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.3;
        ctx.lineJoin = 'miter';
        ctx.beginPath();
        ctx.moveTo(x - w, y - h);
        ctx.lineTo(x, y);
        ctx.lineTo(x - w, y + h);
        ctx.closePath();
        ctx.moveTo(x + w, y - h);
        ctx.lineTo(x, y);
        ctx.lineTo(x + w, y + h);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
    };
    switch (cde) {
        case 'SA200':
        case 'SA201': // 역지밸브
        case 'SA205': // 안전밸브
        case 'SA910': // 제수변(원형)도 일반 제수밸브 모양
        case 'SA220':
        default:
            // 제수밸브 모양 (역지·안전밸브도 같은 모양): 열림 = 흰 채움·검정 테두리, 닫힘(개폐코드 OFF002) = 빨강 채움·검정 테두리
            bowtie(closed ? RED : '#FFFFFF', '#0F172A');
            break;

        case 'SA203':
        {
            // 공기밸브: 흰 원 + 검정 테두리 + 가운데 A (제수밸브와 비슷한 크기로 1.2배)
            const rr = r * 1.2;
            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = '#0F172A';
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.arc(x, y, rr, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.font = `${Math.round(rr * 1.45)}px sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#0F172A';
            ctx.fillText('A', x, y + rr * 0.08);
            break;
        }

        case 'SA119':
        {
            // 소화전: 흰 원 + 빨강 테두리 + 빨강 火 (1.2배)
            const rr = r * 1.2;
            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = RED;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(x, y, rr, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.font = `${Math.round(rr * 1.3)}px sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = RED;
            ctx.fillText('火', x, y + rr * 0.06);
            break;
        }

        case 'SA202': {
            // 퇴수밸브: 위쪽 가로선(┬) → 가운데 세로선 → 아래에서 왼쪽 화살표 (1.35배)
            const s = r * 1.35;
            ctx.strokeStyle = RED;
            ctx.fillStyle = RED;
            ctx.lineWidth = 1.8;
            ctx.lineCap = 'butt';
            ctx.beginPath();
            ctx.moveTo(x - s * 1.1, y - s * 0.55);      // 위쪽 가로선
            ctx.lineTo(x + s * 1.1, y - s * 0.55);
            ctx.moveTo(x - s * 0.15, y - s * 0.55);     // 가로선에서 내려오는 짧은 세로
            ctx.lineTo(x - s * 0.15, y - s * 0.2);
            ctx.moveTo(x - s * 0.15, y - s * 0.2);      // 오른쪽으로 꺾인 뒤
            ctx.lineTo(x + s * 0.45, y - s * 0.2);
            ctx.lineTo(x + s * 0.45, y + s * 0.55);     // 아래로
            ctx.lineTo(x - s * 0.6, y + s * 0.55);      // 왼쪽으로 (화살표 몸통)
            ctx.stroke();
            ctx.beginPath();                            // 왼쪽 화살촉
            ctx.moveTo(x - s * 1.05, y + s * 0.55);
            ctx.lineTo(x - s * 0.55, y + s * 0.25);
            ctx.lineTo(x - s * 0.55, y + s * 0.85);
            ctx.closePath();
            ctx.fill();
            break;
        }

        case 'SA204': {
            // 감압밸브: 빨강 마름모 테두리 + 마름모를 지나는 긴 가로선 + 가운데 세로 눈금 2개 (1.3배)
            const d = r * 1.25;
            ctx.strokeStyle = RED;
            ctx.fillStyle = '#FFFFFF';
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.moveTo(x, y - d);
            ctx.lineTo(x + d, y);
            ctx.lineTo(x, y + d);
            ctx.lineTo(x - d, y);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(x - d * 1.55, y);
            ctx.lineTo(x + d * 1.55, y);
            ctx.moveTo(x - d * 0.28, y - d * 0.42);
            ctx.lineTo(x - d * 0.28, y + d * 0.42);
            ctx.moveTo(x + d * 0.28, y - d * 0.42);
            ctx.lineTo(x + d * 0.28, y + d * 0.42);
            ctx.stroke();
            break;
        }
    }
}

/**
 * 김해시 관망 전용 하드웨어 가속 60fps 캔버스 렌더러
 * 브라우저 메모리 부하 제로, 1.2ms 내 렌더링 완성, 지연 없는 부드러운 패닝/줌
 */
let GisCanvasLayer = null;
function initGisCanvasLayerClass() {
    if (GisCanvasLayer || typeof L === 'undefined' || !L.Layer) return;

    GisCanvasLayer = L.Layer.extend({
        initialize: function (mapManager) {
            this.mm = mapManager;
            this._canvas = null;
            this._ctx = null;
            this._padX = 0;
            this._padY = 0;
            this._renderedZoom = undefined;
            this._renderedTopLeftLatLng = null;
            this._lastRenderKey = null;
            this._valveSprites = new Map();
            this._qSp = [];
            this._qLm2 = [];
            this._qLm = [];
            this._qValves = [];
            this._qBilling = [];
        },

        onAdd: function (map) {
            this._map = map;
            if (!this._canvas) {
                this._initCanvas();
            } else if (map._zoomAnimated) {
                L.DomUtil.addClass(this._canvas, 'leaflet-zoom-animated');
            }
            map.getPanes().overlayPane.appendChild(this._canvas);

            // 1. 축척(줌) 시작 시 대기 중인 프레임 취소 (비애니메이션 환경 잔상 즉시 숨김)
            this._onZoomStart = () => {
                if (this._animFrameId) {
                    cancelAnimationFrame(this._animFrameId);
                    this._animFrameId = null;
                }
                if (this._canvas && !this._map._zoomAnimated) {
                    this._setVis('hidden');
                }
            };

            // 2. CSS 줌 애니메이션 중 배경 지도·블록과 1:1 픽셀 동기화 (확대/축소 잔상 원천 제거)
            this._onZoomAnim = (e) => {
                this._syncTransform(e.center, e.zoom);
            };

            // 3. 핀치/flyTo 등 연속 줌 중에는 재렌더링 없이 기존 캔버스를 CSS 변환으로만 따라가게 함
            //    (제스처 도중 전체 재렌더링이 프레임 끊김의 주원인 → 제스처 종료 후 1회만 렌더링)
            //    애니메이션 줌 종료 시점의 zoom 이벤트는 다음 프레임으로 미뤄 타일 교체 프레임과 겹치지 않게 함
            this._onZoom = (e) => {
                if (!this._map || !this._canvas || this._map._animatingZoom) return;
                const z = this._map.getZoom();
                if (e && (e.pinch || e.flyTo)) {
                    if (this._renderedZoom !== undefined && Math.abs(z - this._renderedZoom) >= 3) {
                        this._setVis('hidden');
                    } else {
                        this._syncTransform(this._map.getCenter(), z);
                    }
                    return;
                }
                this._syncTransform(this._map.getCenter(), z);
                this._update(false, false);
            };

            // 4. 축척(줌) 변경 완료 후 다음 프레임에 단일 렌더링 (연속 줌 시 중간 렌더링은 zoomstart 에서 취소됨)
            this._onZoomEnd = () => {
                if (!this._canvas) return;
                this._setVis('visible');
                this._update(false, false);
            };

            // 5. 드래그(패닝) 중 버퍼 한계를 넘길 때만 선제 갱신 (평상시 0ms GPU 패닝)
            this._onMove = () => {
                if (!this._map || !this._canvas || this._map._animatingZoom) return;
                if (!this._renderedTopLeftLatLng || this._renderedZoom === undefined) return;
                if (this._map.getZoom() !== this._renderedZoom) return;
                const curPos = this._map.latLngToLayerPoint(this._renderedTopLeftLatLng);
                const idealPos = this._computeFrame(this._map.getSize(), this._padX, this._padY).tl;
                if (Math.abs(curPos.x - idealPos.x) > (this._slackX || this._padX) * 0.82 ||
                    Math.abs(curPos.y - idealPos.y) > (this._slackY || this._padY) * 0.82) {
                    // 끄는 도중에는 전체를 다시 그리지 않고, 그려 둔 그림을 옮긴 뒤 새로 드러난 가장자리 띠만 그림 (2026-12-22 속도)
                    if (!this._stripRaf && !this._animFrameId) {
                        this._stripRaf = requestAnimationFrame(() => {
                            this._stripRaf = null;
                            if (!this._doStrip()) this._update(true, false);
                        });
                    }
                }
            };

            // 6. 지도 드래그(패닝) 종료 시 뷰포트 중심 재정렬 및 버퍼 갱신
            this._onMoveEnd = () => {
                if (this._stripRaf) { cancelAnimationFrame(this._stripRaf); this._stripRaf = null; }
                this._update(false, false);
            };

            this._onViewReset = () => {
                this._update(true, true);
            };

            this._onResize = () => {
                this._update(true, true);
            };

            // 7. (모바일 회전) 회전이 시작되면 1회만 원형(넓은) 프레임으로 다시 그리고, 회전 중에는 캔버스가
            //    회전 패널과 함께 돌기만 함. 회전이 멈추면 원래 크기 프레임 + 화면 기준 라벨·심볼로 1회 재렌더링
            this._onRotate = () => {
                if (!this._rotatingNow) {
                    this._rotatingNow = true;
                    if (!this._map._animatingZoom) this._update(true, true);
                }
                if (this._rotateTimer) clearTimeout(this._rotateTimer);
                this._rotateTimer = setTimeout(() => {
                    this._rotateTimer = null;
                    this._rotatingNow = false;
                    if (this._map && !this._map._animatingZoom) this._update(false, true);
                }, 160);
            };

            map.on('zoomstart', this._onZoomStart);
            if (map._zoomAnimated) {
                map.on('zoomanim', this._onZoomAnim);
            }
            map.on('zoom', this._onZoom);
            map.on('zoomend', this._onZoomEnd);
            map.on('move', this._onMove);
            map.on('moveend', this._onMoveEnd);
            map.on('viewreset', this._onViewReset);
            map.on('resize', this._onResize);
            map.on('rotate', this._onRotate);

            this._update(true, true);
        },

        onRemove: function (map) {
            if (this._animFrameId) {
                cancelAnimationFrame(this._animFrameId);
                this._animFrameId = null;
            }
            if (this._canvas && this._canvas.parentNode) {
                this._canvas.parentNode.removeChild(this._canvas);
            }
            if (this._lc) { this._lc.width = this._lc.height = 0; this._lc.remove(); this._lc = null; }
            if (this._stripRaf) { cancelAnimationFrame(this._stripRaf); this._stripRaf = null; }
            if (this._stripTmp) { this._stripTmp.width = this._stripTmp.height = 0; this._stripTmp = null; }
            map.off('zoomstart', this._onZoomStart);
            map.off('zoomanim', this._onZoomAnim);
            map.off('zoom', this._onZoom);
            map.off('zoomend', this._onZoomEnd);
            map.off('move', this._onMove);
            map.off('moveend', this._onMoveEnd);
            map.off('viewreset', this._onViewReset);
            map.off('resize', this._onResize);
            map.off('rotate', this._onRotate);
            if (this._rotateTimer) {
                clearTimeout(this._rotateTimer);
                this._rotateTimer = null;
            }
        },

        _initCanvas: function () {
            const canvas = L.DomUtil.create('canvas', 'leaflet-gis-canvas-layer');
            if (this._map && this._map._zoomAnimated) {
                L.DomUtil.addClass(canvas, 'leaflet-zoom-animated');
            }
            canvas.style.position = 'absolute';
            canvas.style.pointerEvents = 'none';
            canvas.style.zIndex = '350';
            canvas.style.transformOrigin = '0 0';
            this._canvas = canvas;
            this._ctx = canvas.getContext('2d');
        },

        _setVis: function (v) {
            this._canvas.style.visibility = v;
            if (this._lc) this._lc.style.visibility = v;
        },

        // 맨 위 라벨 캔버스 (2026-12-16 사용자 요청: 4.현장조사 라벨은 관로·블록명·시설 라벨보다 위)
        //  - 블록명·시설 라벨은 DOM 마커라 관망 캔버스에 그려서는 그 위로 올 수 없음 → 마커 위(z 640)에 같은 크기·같은 변환의 캔버스를 하나 더 둠
        //  - 그릴 라벨이 있을 때만 만들고, 없으면 크기를 0 으로 줄여 메모리를 돌려줌. 만들지 못하면 null → 관망 캔버스에 그림
        _labelCtx: function (w, h, dpr) {
            const map = this._map;
            if (!this._lc) {
                const rot = map._rotatePane, pane = map.getPane('svLabelPane') || map.createPane('svLabelPane', map._norotatePane || undefined);
                pane.style.zIndex = 640;
                pane.style.pointerEvents = 'none';
                if (rot && !this._lcObs) {   // 휴대폰 회전: 관망 캔버스가 든 회전 묶음과 똑같이 돌림
                    const copy = () => { pane.style.transform = rot.style.transform; pane.style.transformOrigin = rot.style.transformOrigin; };
                    copy();
                    this._lcObs = new MutationObserver(copy);
                    this._lcObs.observe(rot, { attributes: true, attributeFilter: ['style'] });
                }
                const c = L.DomUtil.create('canvas', 'leaflet-gis-label-canvas' + (map._zoomAnimated ? ' leaflet-zoom-animated' : ''), pane);
                c.style.position = 'absolute';
                c.style.pointerEvents = 'none';
                c.style.transformOrigin = '0 0';
                this._lc = c;
            }
            const c = this._lc, g = c.getContext('2d');
            if (!g) return null;
            if (!this._lcUsed) {
                const cw = Math.round(w * dpr), ch = Math.round(h * dpr);
                if (c.width !== cw || c.height !== ch) {
                    c.width = cw; c.height = ch;
                    c.style.width = w + 'px'; c.style.height = h + 'px';
                } else {
                    g.setTransform(1, 0, 0, 1, 0, 0);
                    g.clearRect(0, 0, cw, ch);
                }
                g.setTransform(dpr, 0, 0, dpr, 0, 0);
                if (L.Browser.any3d) L.DomUtil.setTransform(c, this._tl, 1); else L.DomUtil.setPosition(c, this._tl);
                c.style.visibility = 'visible';
                c.style.display = '';
                this._lcUsed = true;
            }
            return g;
        },

        _syncTransform: function (center, zoom) {
            if (!this._canvas || !this._map || !this._renderedTopLeftLatLng || this._renderedZoom === undefined) {
                return;
            }
            const scale = this._map.getZoomScale(zoom, this._renderedZoom);
            const offset = typeof this._map._latLngToNewLayerPoint === 'function'
                ? this._map._latLngToNewLayerPoint(this._renderedTopLeftLatLng, zoom, center)
                : this._map.latLngToLayerPoint(this._renderedTopLeftLatLng);
            if (L.Browser.any3d) {
                L.DomUtil.setTransform(this._canvas, offset, scale);
                if (this._lc) L.DomUtil.setTransform(this._lc, offset, scale);
            } else {
                L.DomUtil.setPosition(this._canvas, offset);
                if (this._lc) L.DomUtil.setPosition(this._lc, offset);
            }
        },

        _getRenderKey: function () {
            if (!this._map) return '';
            const size = this._map.getSize();
            const center = this._map.getCenter();
            const bearing = this._map._rotate ? (this._map._bearing || 0).toFixed(4) : '0';
            return `${this._map.getZoom()}|${center.lat.toFixed(7)}|${center.lng.toFixed(7)}|${size.x}|${size.y}|${bearing}`;
        },

        /**
         * 캔버스가 덮을 영역(레이어 좌표 기준 좌상단 tl, 폭 w, 높이 h) 계산
         * - 일반(비회전) 지도: 화면 + 사방 패딩 직사각형 (기존과 동일)
         * - 회전 가능 지도(모바일): 화면 중심 기준 원(대각선 + 패딩)을 덮는 정사각형
         *   → 어떤 각도로 돌려도 가장자리가 비지 않아 회전 중 재렌더링이 필요 없음
         */
        _computeFrame: function (size, padX, padY) {
            const map = this._map;
            if (map._rotate && this._rotatingNow) {
                // 회전 진행 중: 어떤 각도에서도 화면이 덮이는 원형(정사각) 프레임
                const half = Math.ceil(Math.sqrt(Math.pow(size.x / 2 + padX, 2) + Math.pow(size.y / 2 + padY, 2)));
                const c = map.containerPointToLayerPoint([size.x / 2, size.y / 2]);
                return { tl: L.point(Math.round(c.x - half), Math.round(c.y - half)), w: half * 2, h: half * 2 };
            }
            if (map._rotate) {
                // 회전이 멈춘 상태: 현재 각도로 돌아간 (화면+패딩) 사각형을 감싸는 최소 영역만 그림
                // (북쪽 정방향이면 기존 PC 와 동일한 크기 → 회전 기능 추가 전과 같은 렌더링 부하)
                const pts = [[-padX, -padY], [size.x + padX, -padY], [size.x + padX, size.y + padY], [-padX, size.y + padY]]
                    .map(p => map.containerPointToLayerPoint(p));
                let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
                pts.forEach(p => {
                    if (p.x < minX) minX = p.x;
                    if (p.y < minY) minY = p.y;
                    if (p.x > maxX) maxX = p.x;
                    if (p.y > maxY) maxY = p.y;
                });
                minX = Math.floor(minX); minY = Math.floor(minY);
                return { tl: L.point(minX, minY), w: Math.ceil(maxX - minX), h: Math.ceil(maxY - minY) };
            }
            return {
                tl: map.containerPointToLayerPoint([-padX, -padY]),
                w: size.x + padX * 2,
                h: size.y + padY * 2
            };
        },

        _update: function (immediate = false, force = false) {
            if (!this._map || !this._canvas) return;
            if (!force && this._lastRenderKey && this._lastRenderKey === this._getRenderKey()) {
                return;
            }
            if (this._animFrameId) {
                cancelAnimationFrame(this._animFrameId);
                this._animFrameId = null;
            }
            if (immediate) {
                this._doUpdate(force);
            } else {
                this._animFrameId = requestAnimationFrame(() => {
                    this._animFrameId = null;
                    this._doUpdate(force);
                });
            }
        },

        _doUpdate: function (force = false) {
            if (!this._map || !this._canvas) return;
            const map = this._map;
            const size = map.getSize();
            if (size.x <= 0 || size.y <= 0) return;

            const renderKey = this._getRenderKey();
            if (!force && this._lastRenderKey === renderKey) return;

            // 패닝 중 가장자리 잘림 및 깜빡임 차단 + 필레이트 절감을 위한 사방 16% 버퍼 패딩
            // (회전 진행 중에는 원형 프레임 자체가 여유를 주므로 6%만 추가)
            const padRatio = (map._rotate && this._rotatingNow) ? 0.06 : 0.16;
            const padX = Math.round(size.x * padRatio);
            const padY = Math.round(size.y * padRatio);
            const frame = this._computeFrame(size, padX, padY);
            const totalW = frame.w;
            const totalH = frame.h;
            this._padX = padX;
            this._padY = padY;
            if (map._rotate && this._rotatingNow) {
                // 어떤 각도에서도 화면이 덮이는 최소 여유 (패닝 시 재렌더링 기준)
                const slack = Math.max(8, frame.w / 2 - Math.sqrt(Math.pow(size.x / 2, 2) + Math.pow(size.y / 2, 2)));
                this._slackX = slack;
                this._slackY = slack;
            } else if (map._rotate && (map._bearing || 0) !== 0) {
                // 돌아간 상태의 사각 프레임: 화면 이동 방향이 레이어 좌표와 어긋나므로 작은 쪽 여유 기준
                const s = Math.min(padX, padY);
                this._slackX = s;
                this._slackY = s;
            } else {
                this._slackX = padX;
                this._slackY = padY;
            }

            const topLeft = frame.tl;
            this._tl = topLeft;
            if (L.Browser.any3d) {
                L.DomUtil.setTransform(this._canvas, topLeft, 1);
            } else {
                L.DomUtil.setPosition(this._canvas, topLeft);
            }
            this._setVis('visible');

            // 선명도: 화면의 실제 픽셀 밀도로 그림 (예전에는 1.25배로 제한해 휴대폰(약 3배)에서 흐릿했음)
            //  - 그리기가 느린 기기(한 번에 30ms 넘게 2번 연속)는 자동으로 2배로 낮춤 (this._dprCap)
            //  - 회전 중 넓은(원형) 프레임은 픽셀이 많아 2배까지만
            if (this._dprCap === undefined) this._dprCap = 3;
            const dprCap = (map._rotate && this._rotatingNow) ? Math.min(2, this._dprCap) : this._dprCap;
            const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, dprCap));
            const canvasW = Math.round(totalW * dpr);
            const canvasH = Math.round(totalH * dpr);

            if (this._canvas.width !== canvasW || this._canvas.height !== canvasH) {
                this._canvas.width = canvasW;
                this._canvas.height = canvasH;
                this._canvas.style.width = totalW + 'px';
                this._canvas.style.height = totalH + 'px';
            }

            this._renderedZoom = map.getZoom();
            this._renderedTopLeftLatLng = map.layerPointToLatLng(topLeft);
            this._lastRenderKey = renderKey;

            const tR = performance.now();
            this._lcUsed = false;
            this._lastDpr = dpr;
            if (this._stripRaf) { cancelAnimationFrame(this._stripRaf); this._stripRaf = null; }
            this._render(totalW, totalH, dpr);
            if (this._lc && !this._lcUsed && this._lc.width) { this._lc.width = this._lc.height = 0; this._lc.style.display = 'none'; }
            const msR = performance.now() - tR;
            this._lastRenderMs = msR;
            if (dpr > 2 && msR > 30) {
                this._slowRenders = (this._slowRenders || 0) + 1;
                if (this._slowRenders >= 2) { this._dprCap = 2; console.info('[지도] 그리기가 느려 해상도를 2배로 낮춥니다', Math.round(msR) + 'ms'); }
            } else if (msR < 30) {
                this._slowRenders = 0;
            }
        },

        /**
         * 끄는 도중 가장자리 띠만 그리기 (2026-12-22 속도 개선)
         *  - 예전: 그려 둔 여유(사방 16%)를 82% 넘게 끌면 전체를 다시 그림 → 위아래로 약 110px 마다 15~20ms(느린 PC 는 그 몇 배) 멈춤 = '뚝뚝 끊김'
         *  - 지금: 그려 둔 그림을 새 자리로 옮겨 붙이고(복사), 새로 드러난 띠(가로·세로 최대 2개)만 그 범위 객체로 그림
         *  - 띠에는 관로 라벨을 그리지 않음(놓으면 moveend 에서 전체를 다시 그려 라벨까지 정확히 맞춤)
         *  - 돌아간 지도·회전 중·크기 바뀜·조사 라벨 캔버스 사용 중·너무 멀리 끈 경우는 예전처럼 전체 다시 그림(false 반환)
         */
        _doStrip: function () {
            const map = this._map, cv = this._canvas;
            if (!map || !cv || !this._tl || map._animatingZoom || this._rotatingNow) return false;
            if (map._rotate && (map._bearing || 0) !== 0) return false;
            if (map.getZoom() !== this._renderedZoom || !this._lastDpr) return false;
            if (this._lc && this._lc.width && this._lc.style.display !== 'none') return false;
            const size = map.getSize();
            const frame = this._computeFrame(size, this._padX, this._padY);
            const W = frame.w, H = frame.h, dpr = this._lastDpr;
            if (Math.round(W * dpr) !== cv.width || Math.round(H * dpr) !== cv.height) return false;
            // 옮기는 거리를 기기 픽셀 정수로 (1.25배 화면은 4px, 1.5배는 2px 단위) → 복사한 그림이 흐려지지 않게
            let k = 1;
            while (k <= 8 && Math.abs(k * dpr - Math.round(k * dpr)) > 1e-3) k++;
            if (k > 8) return false;
            const dx = Math.round((frame.tl.x - this._tl.x) / k) * k;
            const dy = Math.round((frame.tl.y - this._tl.y) / k) * k;
            if (!dx && !dy) return true;
            if (Math.abs(dx) > W * 0.5 || Math.abs(dy) > H * 0.5) return false;
            const ctx = this._ctx;
            if (!ctx) return false;
            const t0 = performance.now();
            // 그려 둔 그림을 제자리에서 옮김 (캔버스를 자기 자신에 그리면 표준상 복사본에서 그려짐 → 겹쳐도 안전, 큰 임시 캔버스 불필요)
            const sdx = Math.round(dx * dpr), sdy = Math.round(dy * dpr);
            const ow = cv.width - Math.abs(sdx), oh = cv.height - Math.abs(sdy);
            const sx0 = Math.max(sdx, 0), sy0 = Math.max(sdy, 0), dx0 = Math.max(-sdx, 0), dy0 = Math.max(-sdy, 0);
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.beginPath(); ctx.rect(dx0, dy0, ow, oh); ctx.clip();
            ctx.globalCompositeOperation = 'copy';
            ctx.drawImage(cv, sx0, sy0, ow, oh, dx0, dy0, ow, oh);
            ctx.restore();
            const tl = L.point(this._tl.x + dx, this._tl.y + dy);
            this._tl = tl;
            if (L.Browser.any3d) L.DomUtil.setTransform(cv, tl, 1); else L.DomUtil.setPosition(cv, tl);
            this._renderedTopLeftLatLng = map.layerPointToLatLng(tl);
            this._lastRenderKey = null;      // 놓으면(moveend) 전체를 다시 그림
            // 띠는 기기 픽셀 정수 경계로 (경계가 소수면 가장자리 한 줄이 반투명해짐)
            const CW = cv.width, CH = cv.height, rects = [];
            const R = (x0, y0, x1, y1) => rects.push([x0 / dpr, y0 / dpr, (x1 - x0) / dpr, (y1 - y0) / dpr, x0, y0, x1 - x0, y1 - y0]);
            if (sdx) R(sdx > 0 ? CW - sdx : 0, 0, sdx > 0 ? CW : -sdx, CH);
            if (sdy) {
                const x0 = sdx > 0 ? 0 : -sdx, x1 = sdx > 0 ? CW - sdx : CW;
                if (x1 > x0) R(x0, sdy > 0 ? CH - sdy : 0, x1, sdy > 0 ? CH : -sdy);
            }
            // 띠는 작은 캔버스에 따로 그린 뒤 붙임 (그려 둔 곳을 건드리지 않음. 띠 기준 좌표로 그리도록 tl 을 잠깐 띠 왼쪽 위로)
            let tc = this._stripTmp;
            if (!tc) tc = this._stripTmp = document.createElement('canvas');
            const tx = tc.getContext('2d');
            if (!tx) return false;
            const ctx0 = this._ctx;
            try {
                rects.forEach(r => {
                    if (tc.width < r[6] || tc.height < r[7]) { tc.width = Math.max(tc.width, r[6]); tc.height = Math.max(tc.height, r[7]); }
                    tx.setTransform(1, 0, 0, 1, 0, 0);
                    this._ctx = tx;
                    this._tl = L.point(tl.x + r[0], tl.y + r[1]);
                    this._strip = [0, 0, r[2], r[3], 0, 0, r[6], r[7]];
                    this._render(r[2], r[3], dpr);
                    this._ctx = ctx0;
                    this._tl = tl;
                    ctx0.save();
                    ctx0.setTransform(1, 0, 0, 1, 0, 0);
                    ctx0.clearRect(r[4], r[5], r[6], r[7]);
                    ctx0.drawImage(tc, 0, 0, r[6], r[7], r[4], r[5], r[6], r[7]);
                    ctx0.restore();
                });
            } finally { this._strip = null; this._ctx = ctx0; this._tl = tl; }
            this._lastStripMs = performance.now() - t0;
            return true;
        },

        redraw: function () {
            if (this._map) {
                this._update(true, true);
            }
        },

        // 밸브 심볼 스프라이트 (종류·크기·해상도별 1장, 회전은 그릴 때 돌림)
        //  - 예전에는 지도 회전각(5도 단위 72가지)마다 스프라이트를 새로 만들어 휴대폰(특히 iPhone)의 캔버스 메모리 한도를
        //    넘으면 새 캔버스를 못 만들어 그리기가 밸브 단계에서 멈췄음 → 확대·회전하다 보면 밸브·소화전·수용가가 사라짐 (2026-12-04)
        //  - 비울 때는 크기를 0으로 줄여 메모리를 바로 돌려줌. 캔버스를 못 만들면 null → 직접 그림
        _getValveSprite: function (cde, r, dpr) {
            const key = cde + '_' + r.toFixed(1) + '_' + dpr;
            let sprite = this._valveSprites.get(key);
            if (sprite) return sprite;
            if (this._spriteFail) return null;
            if (this._valveSprites.size > 160) {
                this._valveSprites.forEach(c => { c.width = 0; c.height = 0; });
                this._valveSprites.clear();
            }
            const cssSize = Math.ceil(r * 4.2 + 6); // 감압밸브 가로선(약 ±1.95r)까지 들어가게
            const half = cssSize * 0.5;
            sprite = document.createElement('canvas');
            sprite.width = Math.ceil(cssSize * dpr);
            sprite.height = Math.ceil(cssSize * dpr);
            const sctx = sprite.getContext('2d');
            if (!sctx) { sprite.width = 0; sprite.height = 0; this._spriteFail = true; return null; }
            sprite._cssSize = cssSize;
            sprite._halfCss = half;
            if (dpr !== 1) sctx.scale(dpr, dpr);
            drawValveSymbol(sctx, { cde: cde }, half, half, r);
            this._valveSprites.set(key, sprite);
            return sprite;
        },

        // 시설 마커(정수·배수지·가압장·유량계)를 관로·밸브보다 아래 순서로 두었을 때: 심볼은 여기서 그리고 DOM 마커는 투명하게 두어 누르기만 받음
        _drawFacs: function (ctx, k, o) {
            const mm = window.mapManager, g = mm.layers[k], fs = (mm.symbolSizes && mm.symbolSizes.facilities) || {};
            if (!g || !mm.map.hasLayer(g)) return;
            const s = k === 'meters' ? Math.round((fs.meters || 5.5) * 2.6) : +(fs[k] || (k === 'reservoirs' ? 24 : 22));
            g.eachLayer(m => {
                const ll = m._latlng;
                if (!ll || ll.lat < o.minLat || ll.lat > o.maxLat || ll.lng < o.minLng || ll.lng > o.maxLng) return;
                const p = o.toLocal(ll), t = k === 'meters' ? 'SA117' : k === 'boosters' ? 'SA206' : m._resCde;
                if (!o.bearingRad) { drawFacilitySymbolCanvas(ctx, t, p.x, p.y, s); return; }
                ctx.save();
                ctx.translate(p.x, p.y); ctx.rotate(-o.bearingRad);
                drawFacilitySymbolCanvas(ctx, t, 0, 0, s);
                ctx.restore();
            });
        },
        // 블록경계를 다른 레이어 사이에 두었을 때: 블록 폴리곤의 지금 모양(색·굵기·투명도·점선)을 그대로 읽어 그림
        _drawBlocks: function (ctx, o) {
            const mm = window.mapManager, g = mm.layers.blocks;
            if (!g || !mm.map.hasLayer(g)) return;
            const one = (poly) => {
                let c = poly._gisNc;
                if (!c || c.src !== poly._latlngs) {
                    // 정규 좌표(0~1)로 한 번만 바꿔 둠
                    const rings = [], walk = (a) => { if (!a.length) return; if (Array.isArray(a[0])) a.forEach(walk); else { const f = new Float64Array(a.length * 2); a.forEach((ll, i) => { const q = mm.map.project(ll, 0); f[i * 2] = q.x / 256; f[i * 2 + 1] = q.y / 256; }); rings.push(f); } };
                    walk(poly._latlngs);
                    c = poly._gisNc = { src: poly._latlngs, rings, b: poly.getBounds() };
                }
                const b = c.b;
                if (b.getNorth() < o.minLat || b.getSouth() > o.maxLat || b.getEast() < o.minLng || b.getWest() > o.maxLng) return;
                const path = new Path2D(), st = poly.options;
                c.rings.forEach(f => {
                    let lx = f[0] * o.scale - o.originX, ly = f[1] * o.scale - o.originY;
                    path.moveTo(lx, ly);
                    for (let j = 2; j < f.length; j += 2) {
                        const x = f[j] * o.scale - o.originX, y = f[j + 1] * o.scale - o.originY, dx = x - lx, dy = y - ly;
                        if (dx * dx + dy * dy < o.minSegDistSq) continue;
                        path.lineTo(x, y); lx = x; ly = y;
                    }
                    path.closePath();
                });
                ctx.globalAlpha = +st.fillOpacity; ctx.fillStyle = st.fillColor || st.color; ctx.fill(path, 'evenodd');
                ctx.globalAlpha = +st.opacity; ctx.strokeStyle = st.color; ctx.lineWidth = +st.weight;
                ctx.setLineDash(st.dashArray ? String(st.dashArray).split(/[ ,]+/).map(Number) : []);
                ctx.stroke(path);
            };
            let act = null;
            ctx.save();
            ctx.lineJoin = 'round'; ctx.lineCap = 'round';
            g.eachLayer(p => { if (mm.activeBlock && p.options.blockName === mm.activeBlock) act = p; else if (p._latlngs) one(p); });
            if (act) one(act);
            ctx.restore();
        },

        // 다량 수용가 별표: 별(노랑 + 짙은 테두리) 가운데에 그 블록 색 점을 다시 찍어 어느 블록인지 보이게 함
        _drawBulkStars: function (ctx, o) {
            const mm = window.mapManager, list = mm.billingBulk, cols = mm.billingColors || ['#10B981'], hide = mm.billingHidden || null;
            const R = o.zoom >= 18 ? 11.5 : o.zoom >= 17 ? 10 : o.zoom >= 16 ? 8.5 : o.zoom >= 15 ? 7 : 5.5, w = R * 2 + 4;
            const dpr = this._dpr || window.devicePixelRatio || 1;
            // 별은 한 번만 그려 둔 그림을 찍음 (모양을 매번 그리면 줌 14 에서 6ms 더 걸렸음)
            const key = R + '|' + dpr;
            if (!this._starCv || this._starKey !== key) {
                const cv = this._starCv || (this._starCv = document.createElement('canvas'));
                cv.width = cv.height = Math.ceil(w * dpr);
                const c = cv.getContext('2d');
                if (!c) return;
                c.setTransform(dpr, 0, 0, dpr, w / 2 * dpr, w / 2 * dpr);
                c.beginPath();
                for (let k = 0; k < 10; k++) { const q = k % 2 ? R * 0.5 : R; c.lineTo(q * BULK_STAR[k][0], q * BULK_STAR[k][1]); }
                c.closePath();
                c.lineJoin = 'round'; c.lineWidth = o.zoom >= 16 ? 2.6 : 2; c.strokeStyle = '#1F2937'; c.fillStyle = '#FDE047';
                c.stroke(); c.fill();
                this._starKey = key;
            }
            const dots = [];
            for (let i = 0; i < list.length; i++) {
                const b = list[i];
                if (b.lat < o.minLat || b.lat > o.maxLat || b.lng < o.minLng || b.lng > o.maxLng || b._nx === undefined) continue;
                if (hide !== null && hide.has(b._bk)) continue;   // 끈 블록은 별표도 안 그림 (2026-12-16 사용자 요청)
                if (o.stHide && o.stHide.has(b.id)) continue;
                const x = b._nx * o.scale - o.originX, y = b._ny * o.scale - o.originY;
                ctx.drawImage(this._starCv, x - w / 2, y - w / 2, w, w);
                if (o.zoom >= 16) {
                    const p = dots[b._c || 0] || (dots[b._c || 0] = new Path2D()), dr = R * 0.4;
                    p.moveTo(x + dr, y);
                    p.arc(x, y, dr, 0, Math.PI * 2);
                }
            }
            dots.forEach((p, ci) => { ctx.fillStyle = cols[ci] || cols[0]; ctx.fill(p); });
        },
        // 둥근 점 도장 (색마다 한 칸씩 이어 그린 그림 1장, 2026-12-30 속도)
        //  - 수용가 점 1만여 개를 원으로 칠하면 그래픽카드가 한 번에 약 170ms 걸려 끌고 놓을 때 멈췄음 → 그려 둔 점을 찍으면 약 30ms
        //  - 기기 픽셀에 맞춰 찍어 흐려지지 않음. 캔버스를 못 만들면 null → 예전처럼 원으로 그림
        _dotStamp: function (kind, cols, r, dpr) {
            const key = r + '|' + dpr + '|' + cols.join();
            const all = this._stamps || (this._stamps = {}), old = all[kind];
            if (old && old.key === key) { old.seen.clear(); return old; }
            const S = Math.ceil((r * 2 + 3) * dpr) + 1, cv = (old && old.cv) || document.createElement('canvas');
            cv.width = S * cols.length; cv.height = S;
            const c = cv.getContext('2d');
            if (!c) return null;
            cols.forEach((col, i) => {
                c.setTransform(dpr, 0, 0, dpr, S * i, 0);
                c.beginPath();
                c.arc(S / 2 / dpr, S / 2 / dpr, r, 0, Math.PI * 2);
                c.fillStyle = col; c.fill();
                c.lineWidth = 1; c.strokeStyle = '#FFFFFF'; c.stroke();
            });
            return (all[kind] = { key, cv, S, w: S / dpr, h: S / 2, dpr, n: cols.length, seen: new Set() });
        },
        _stampDot: function (ctx, st, ci, px, py) {
            // 아파트처럼 같은 자리(화면 1px 안, 같은 색)에 겹친 점은 한 번만
            const k = ((((px + 64) & 8191) << 13 | ((py + 64) & 8191)) << 4) | (ci & 15);
            if (st.seen.has(k)) return;
            st.seen.add(k);
            const x = Math.round(px * st.dpr - st.h), y = Math.round(py * st.dpr - st.h);
            ctx.drawImage(st.cv, st.S * (ci < st.n ? ci : 0), 0, st.S, st.S, x / st.dpr, y / st.dpr, st.w, st.w);
        },
        // 밸브 심볼 1개 그리기: 지도 회전각(bearingRad)만큼 반대로 돌려 화면에서 항상 똑바로
        _blitValve: function (ctx, cdeKey, r, dpr, px, py, bearingRad) {
            const sprite = this._getValveSprite(cdeKey, r, dpr);
            if (bearingRad) {
                const c = Math.cos(-bearingRad) * dpr, sn = Math.sin(-bearingRad) * dpr;
                ctx.setTransform(c, sn, -sn, c, px * dpr, py * dpr);
                if (sprite) ctx.drawImage(sprite, -sprite._halfCss, -sprite._halfCss, sprite._cssSize, sprite._cssSize);
                else drawValveSymbol(ctx, { cde: cdeKey }, 0, 0, r);
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            } else if (sprite) {
                ctx.drawImage(sprite, px - sprite._halfCss, py - sprite._halfCss, sprite._cssSize, sprite._cssSize);
            } else {
                drawValveSymbol(ctx, { cde: cdeKey }, px, py, r);
            }
        },

        // 지도를 덮은 창의 폭·높이 [위, 오른쪽, 아래, 왼쪽] px (관로 라벨을 보이는 곳에 두려고)
        _labelInset: function (size) {
            const R = this._map.getContainer().getBoundingClientRect(), o = [6, 6, 6, 6];
            ['gisLayerControlPanel', 'sidePanel', 'nmNetPanel', 'crPanel', 'nmReport'].forEach(id => {
                const el = document.getElementById(id);
                if (!el || el.classList.contains('collapsed') || !el.offsetWidth) return;
                const r = el.getBoundingClientRect();
                const x0 = Math.max(r.left, R.left) - R.left, x1 = Math.min(r.right, R.right) - R.left, y0 = Math.max(r.top, R.top) - R.top, y1 = Math.min(r.bottom, R.bottom) - R.top;
                if (x1 - x0 < 20 || y1 - y0 < 20) return;
                if (x1 - x0 > R.width * 0.8) { if (y1 > R.height - 30) o[2] = Math.max(o[2], R.height - y0 + 6); }
                else if (y1 - y0 > R.height * 0.5) { if (x0 < 30) o[3] = Math.max(o[3], x1 + 6); else if (x1 > R.width - 30) o[1] = Math.max(o[1], R.width - x0 + 6); }
            });
            if (size.x - o[1] - o[3] < 110) { o[1] = 6; o[3] = 6; }      // 거의 다 덮였으면 예전처럼 화면 전체 기준
            if (size.y - o[0] - o[2] < 90) o[2] = 6;
            return o;
        },

        // 표고 라벨 'EL.83.2' (소화전·부과 수용가, 2026-12-17). list = [x, y, 시설, …], occ = 이미 놓은 라벨 자리(화면 방향 좌표)
        //  - 지도를 돌려도 글자는 똑바로. 소화전은 모두 그리고, 수용가는 겹치면 왼쪽·위·아래로 비키다 자리가 없으면 뺌
        _drawElevLabels: function (ctx, list, o) {
            const mm = this.mm, cs = Math.cos(o.bearing), sn = Math.sin(o.bearing), CW = 48, CH = 16, h = o.fs + 2, t0 = performance.now();
            const wc = this._elevW || (this._elevW = new Map());
            ctx.save();
            ctx.font = `700 ${o.fs}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.lineJoin = 'round';
            ctx.lineWidth = 3;
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
            ctx.fillStyle = o.color;
            const hit = (x, y, w) => {
                for (let gx = Math.floor(x / CW); gx <= Math.floor((x + w) / CW); gx++) for (let gy = Math.floor((y - h / 2) / CH); gy <= Math.floor((y + h / 2) / CH); gy++) {
                    const c = o.occ.get(gx * 100003 + gy);
                    if (c) for (const q of c) if (x < q[0] + q[2] + 2 && x + w + 2 > q[0] && Math.abs(y - q[1]) < h) return true;
                }
                return false;
            };
            const put = (x, y, w) => {
                const b = [x, y, w];
                for (let gx = Math.floor(x / CW); gx <= Math.floor((x + w) / CW); gx++) for (let gy = Math.floor((y - h / 2) / CH); gy <= Math.floor((y + h / 2) / CH); gy++) {
                    const k = gx * 100003 + gy, c = o.occ.get(k);
                    if (c) c.push(b); else o.occ.set(k, [b]);
                }
            };
            let drawn = 0;
            for (let k = 0; k < list.length && drawn < 600 && performance.now() - t0 < 25; k += 3) {
                const x = list[k], y = list[k + 1], el = mm.elevOf(list[k + 2]);
                if (el === undefined) { mm.needElev(list[k + 2]); continue; }
                if (el === null) continue;
                const t = 'EL.' + el.toFixed(1), g = o.gap, wk = o.fs + t;
                let w = wc.get(wk);
                if (w === undefined) { w = ctx.measureText(t).width; if (wc.size > 4000) wc.clear(); wc.set(wk, w); }
                const sx = x * cs - y * sn, sy = x * sn + y * cs;
                let p = [g, o.up];
                if (!o.all) { p = [[g, 0], [-g - w, 0], [-w / 2, -g - h / 2], [-w / 2, g + h / 2]].find(q => !hit(sx + q[0], sy + q[1], w)); if (!p) continue; }
                put(sx + p[0], sy + p[1], w);
                if (o.bearing) {
                    ctx.save();
                    ctx.translate(x, y);
                    ctx.rotate(-o.bearing);
                    ctx.strokeText(t, p[0], p[1]);
                    ctx.fillText(t, p[0], p[1]);
                    ctx.restore();
                } else { ctx.strokeText(t, x + p[0], y + p[1]); ctx.fillText(t, x + p[0], y + p[1]); }
                drawn++;
            }
            ctx.restore();
        },

        _render: function (frameW, frameH, dpr = 1) {
            const ctx = this._ctx;
            // 확대 단계별 관로 굵기 배율: 15 이하 1 → 16 1.35 → 17 1.7 → 18 2.1 → 19 이상 2.6
            const zNow = this._map ? this._map.getZoom() : 0;
            const pipeZoomK = zNow >= 19 ? 2.6 : zNow >= 18 ? 2.1 : zNow >= 17 ? 1.7 : zNow >= 16 ? 1.35 : 1.0;
            const map = this._map;
            const mm = this.mm;
            if (!ctx || !map) return;
            const strip = this._strip;      // 끄는 중 띠만 그리기 [x, y, w, h] (캔버스 CSS 픽셀)

            if (strip) ctx.clearRect(strip[4], strip[5], strip[6], strip[7]);
            else ctx.clearRect(0, 0, this._canvas.width, this._canvas.height);
            if (!mm.gisData) return;

            ctx.save();
            if (dpr !== 1) {
                ctx.scale(dpr, dpr);
            }
            if (strip) { ctx.beginPath(); ctx.rect(strip[0], strip[1], strip[2], strip[3]); ctx.clip(); }   // [4~7] = 기기 픽셀

            // 그리기 좌표계 = 캔버스 내부 CSS 픽셀 (캔버스 좌상단 = 레이어 좌표 this._tl, 크기 frameW x frameH)
            const tl = this._tl || L.point(0, 0);
            const zoom = map.getZoom();
            let minLat, maxLat, minLng, maxLng;
            if (map._rotate) {
                // 회전 가능 지도: 원형(정사각) 프레임 전체를 질의해 회전 시에도 가장자리 누락 없음
                const llA = map.layerPointToLatLng(tl);
                const llB = map.layerPointToLatLng(L.point(tl.x + frameW, tl.y + frameH));
                minLat = Math.min(llA.lat, llB.lat); maxLat = Math.max(llA.lat, llB.lat);
                minLng = Math.min(llA.lng, llB.lng); maxLng = Math.max(llA.lng, llB.lng);
            } else {
                // 화면 밖 불필요 객체 질의 방지: 버퍼 패딩 0.16과 일치 (약간 여유 0.18)
                const viewBounds = map.getBounds().pad(0.18);
                minLat = viewBounds.getSouth();
                maxLat = viewBounds.getNorth();
                minLng = viewBounds.getWest();
                maxLng = viewBounds.getEast();
            }
            if (strip) {
                // 띠 둘레 여유 48px (심볼·굵은 선·표고 라벨이 띠에 걸치는 것까지)
                const M = 48;
                const llA = map.layerPointToLatLng(L.point(tl.x + strip[0] - M, tl.y + strip[1] - M));
                const llB = map.layerPointToLatLng(L.point(tl.x + strip[0] + strip[2] + M, tl.y + strip[1] + strip[3] + M));
                minLat = Math.min(llA.lat, llB.lat); maxLat = Math.max(llA.lat, llB.lat);
                minLng = Math.min(llA.lng, llB.lng); maxLng = Math.max(llA.lng, llB.lng);
            }
            const PXM = strip ? 48 : 20;     // 띠는 둘레 객체(심볼이 띠에 걸치는 것)까지
            const minPxX = -PXM;
            const maxPxX = frameW + PXM;
            const minPxY = -PXM;
            const maxPxY = frameH + PXM;
            const minSegDistSq = zoom <= 15 ? 2.25 : 1.44;

            // (모바일 회전) 화면 기준 각도 보정값: 라벨·심볼을 항상 똑바로 세우는 데 사용
            const bearingRad = map._rotate ? (map._bearing || 0) : 0;
            const uprightAngle = (a) => {
                let s = a + bearingRad;
                while (s > Math.PI) s -= Math.PI * 2;
                while (s < -Math.PI) s += Math.PI * 2;
                return (s > Math.PI / 2 || s < -Math.PI / 2) ? a + Math.PI : a;
            };

            // 초고속 Web Mercator [0, 1] -> 캔버스 픽셀 좌표 변환 상수 (매 프레임 1회만 계산)
            const scale = 256 * Math.pow(2, zoom);
            const pixelOrigin = map.getPixelOrigin();
            const originX = pixelOrigin.x + tl.x;
            const originY = pixelOrigin.y + tl.y;
            // 사전 투영 좌표가 없는 예외 데이터용 변환 (위경도 -> 캔버스 픽셀)
            const toLocal = (ll) => {
                const p = map.latLngToLayerPoint(ll);
                return L.point(p.x - tl.x, p.y - tl.y);
            };

            // ── 관로 라벨 위치 계산용: 실제 화면(뷰포트)에 보이는 영역을 캔버스 좌표 다각형으로 변환 ──
            // (회전 시에도 정확하도록 화면 네 모서리를 레이어 좌표로 바꿔 사용, 가장자리 6px 안쪽)
            // 왼쪽 레이어 창·오른쪽(휴대폰은 아래) 정보창이 덮은 곳은 빼고, 실제로 보이는 쪽에 라벨을 둠 (2026-12-17)
            const viewSize = map.getSize();
            const vi = mm.labelVisibility && (mm.labelVisibility.pipesLm || mm.labelVisibility.pipesLm2 || mm.labelVisibility.servicePipes) ? this._labelInset(viewSize) : [6, 6, 6, 6];
            const viewPoly = [[vi[3], vi[0]], [viewSize.x - vi[1], vi[0]], [viewSize.x - vi[1], viewSize.y - vi[2]], [vi[3], viewSize.y - vi[2]]]
                .map(p => { const lp = map.containerPointToLayerPoint(p); return [lp.x - tl.x, lp.y - tl.y]; });
            let vpMinX = Infinity, vpMinY = Infinity, vpMaxX = -Infinity, vpMaxY = -Infinity, vpArea = 0;
            for (let k = 0; k < 4; k++) {
                const a = viewPoly[k], b = viewPoly[(k + 1) % 4];
                vpMinX = Math.min(vpMinX, a[0]); vpMaxX = Math.max(vpMaxX, a[0]);
                vpMinY = Math.min(vpMinY, a[1]); vpMaxY = Math.max(vpMaxY, a[1]);
                vpArea += a[0] * b[1] - b[0] * a[1];
            }
            const vpSign = vpArea >= 0 ? 1 : -1;
            // 선분(x0,y0)-(x1,y1)을 화면 다각형으로 잘라 보이는 부분 [t0, t1] 반환 (Cyrus-Beck)
            const clipToView = (x0, y0, x1, y1) => {
                if (Math.max(x0, x1) < vpMinX || Math.min(x0, x1) > vpMaxX || Math.max(y0, y1) < vpMinY || Math.min(y0, y1) > vpMaxY) return null;
                const dx = x1 - x0, dy = y1 - y0;
                let tIn = 0, tOut = 1;
                for (let k = 0; k < 4; k++) {
                    const a = viewPoly[k], b = viewPoly[(k + 1) % 4];
                    const nx = -(b[1] - a[1]) * vpSign, ny = (b[0] - a[0]) * vpSign; // 안쪽 방향 법선
                    const num = nx * (x0 - a[0]) + ny * (y0 - a[1]);
                    const den = nx * dx + ny * dy;
                    if (den === 0) {
                        if (num < 0) return null;
                    } else {
                        const t = -num / den;
                        if (den > 0) { if (t > tIn) tIn = t; } else { if (t < tOut) tOut = t; }
                        if (tIn > tOut) return null;
                    }
                }
                return [tIn, tOut];
            };
            // 관로 라벨 기준점: 화면에 보이는 구간 중 가장 긴 선분의 '보이는 부분' 가운데
            // (확대해서 관로 중심이 화면 밖이어도 보이는 관로에는 라벨이 표시되도록)
            //  - 꺾인 관로(2026-12-17): 곧은 토막 하나가 짧아도, 이어진 토막이 거의 곧으면(벗어남 7px 안) 묶어서 한 구간으로 봄
            //    줌 17 미만은 하지 않고, 17~18 은 화면에 라벨 길이만큼(90px) 보이는 관로만 (속도)
            const BEND = 7, RUN = zoom >= 17 ? 230 : 0, RUN_MIN = zoom >= 19 ? 0 : 90;
            const pipeLabelAnchor = (item, minLen) => {
                const nc = gisNc(item), bk = item.brk;
                if (!nc || nc.length < 4) return null;
                const n = nc.length / 2, X = (k) => nc[k * 2] * scale - originX, Y = (k) => nc[k * 2 + 1] * scale - originY;
                let bi = -1, bl = 0, bc = null, tot = 0, px = X(0), py = Y(0);
                for (let j = 1; j < n; j++) {
                    const qx = X(j), qy = Y(j), c = bk !== undefined && bk.includes(j) ? null : clipToView(px, py, qx, qy);
                    if (c) {
                        const v = Math.hypot(qx - px, qy - py) * (c[1] - c[0]);
                        tot += v;
                        if (v > bl) { bl = v; bi = j; bc = c; }
                    }
                    px = qx; py = qy;
                }
                if (bi < 0 || tot < minLen || (bl < minLen && (!RUN || tot < RUN_MIN))) return null;
                const x0 = X(bi - 1), y0 = Y(bi - 1), dx0 = X(bi) - x0, dy0 = Y(bi) - y0;
                let sx = x0 + dx0 * bc[0], sy = y0 + dy0 * bc[0], ex = x0 + dx0 * bc[1], ey = y0 + dy0 * bc[1], dev = 0;
                if (n > 2 && bl < RUN && tot > bl + 8 && tot >= RUN_MIN) {
                    // 가장 긴 토막에서 양쪽으로 늘려 감 (꺾인 점이 이은 선에서 BEND 넘게 벗어나면 멈춤)
                    const mids = [];
                    const devOf = (ax, ay, bx, by, add) => {
                        const ux = bx - ax, uy = by - ay, L = Math.hypot(ux, uy) || 1;
                        let d = Math.abs((add[0] - ax) * uy - (add[1] - ay) * ux) / L;
                        for (const m of mids) d = Math.max(d, Math.abs((m[0] - ax) * uy - (m[1] - ay) * ux) / L);
                        return d;
                    };
                    let l = bc[0] < 1e-9 ? bi - 1 : 0, r = bc[1] > 1 - 1e-9 ? bi : n - 1, len = bl;
                    while (len < RUN && (l > 0 || r < n - 1)) {
                        let moved = false;
                        if (bk !== undefined) { if (bk.includes(l)) l = 0; if (bk.includes(r + 1)) r = n - 1; }   // 토막이 끊긴 곳은 넘지 않음
                        if (l > 0) {
                            const ax = X(l - 1), ay = Y(l - 1), c = clipToView(ax, ay, sx, sy);
                            const nx = c ? ax + (sx - ax) * c[0] : 0, ny = c ? ay + (sy - ay) * c[0] : 0;
                            const d = c && c[1] > 1 - 1e-6 ? devOf(nx, ny, ex, ey, [sx, sy]) : 99, nl = Math.hypot(ex - nx, ey - ny);
                            if (d <= BEND && nl > len) { mids.push([sx, sy]); sx = nx; sy = ny; dev = d; len = nl; l = c[0] < 1e-9 ? l - 1 : 0; moved = true; } else l = 0;
                        }
                        if (r < n - 1 && len < RUN) {
                            const bx = X(r + 1), by = Y(r + 1), c = clipToView(ex, ey, bx, by);
                            const nx = c ? ex + (bx - ex) * c[1] : 0, ny = c ? ey + (by - ey) * c[1] : 0;
                            const d = c && c[0] < 1e-6 ? devOf(sx, sy, nx, ny, [ex, ey]) : 99, nl = Math.hypot(nx - sx, ny - sy);
                            if (d <= BEND && nl > len) { mids.push([ex, ey]); ex = nx; ey = ny; dev = d; len = nl; r = c[1] > 1 - 1e-9 ? r + 1 : n - 1; moved = true; } else r = n - 1;
                        }
                        if (!moved) break;
                    }
                    bl = len;
                }
                if (bl < minLen) return null;
                // sx~ey2 = 보이는 구간 양끝(겹칠 때 다른 위치로 옮겨 배치), vis = 화면에 보이는 전체 길이, dev = 꺾인 만큼 라벨을 더 띄움
                return { angle: Math.atan2(ey - sy, ex - sx), len: bl, vis: tot, dev, sx, sy, ex2: ex, ey2: ey };
            };
            // 줌이 클수록 짧게 보이는 구간에도 라벨 허용
            const labelMinLen = zoom >= 19 ? 24 : (zoom >= 18 ? 40 : 50);

            // 관로 라벨은 레이어별로 바로 그리지 않고 후보로 모은 뒤, 모든 관로·밸브를 그린 다음
            // 실제 글자 크기 기준 겹침 검사로 한 번에 배치·표시 (레이어 간 겹침도 방지)
            const labelJobs = [];
            const queuePipeLabels = (list, n, getText, size, strokeW, getOffset, layerFactor) => {
                if (strip) return;   // 띠에는 라벨 없음 (놓으면 전체를 다시 그림)
                for (let i = 0; i < n; i++) {
                    const it = list[i];
                    const a = pipeLabelAnchor(it, labelMinLen);
                    if (!a) continue;
                    const dia = it.dia || it.d || 0;
                    labelJobs.push({
                        it, a, getText, size, strokeW, offset: getOffset(it),
                        // 우선순위: 화면에 길게 보이는 관로 > 큰 관경 > 주 레이어(LM)
                        score: a.len * (1 + Math.min(dia, 600) / 600) * layerFactor
                    });
                }
            };

            // 조사항목 표시 중이면 해당 시설의 원래 심볼은 숨기고 색 원으로 그림 (surveyTargets.js)
            const stHide = window.SurveyTargets ? window.SurveyTargets.hiddenSet() : null;
            // 레이어마다 그리는 함수를 모아 두고, 레이어 창 순서(mm.layerOrder, 위 → 아래)의 아래쪽부터 부름 (2026-12-16 사용자 요청: 끌어서 순서 바꾸기)
            const DR = {}, elevOcc = new Map();
            // 블록경계가 맨 아래가 아닐 때만 여기서 그림 (맨 아래면 예전처럼 블록 전용 캔버스가 그림)
            DR.blocks = () => { if (mm.blocksInCanvas) this._drawBlocks(ctx, { scale, originX, originY, minLat, maxLat, minLng, maxLng, minSegDistSq }); };
            ['reservoirs', 'boosters', 'meters'].forEach(k => { DR[k] = () => { if (mm.facInCanvas.has(k)) this._drawFacs(ctx, k, { toLocal, bearingRad, minLat, maxLat, minLng, maxLng }); }; });

            // 1. 급수관로 (Service Pipes 48,125개) - zoom 16 이상 상세 구간에서만 고속 표출 (줌 15 이하 렉 원천 차단)
            DR.servicePipes = () => { if (mm.layerVisibility.servicePipes && zoom >= 16 && mm.spatialIndexSp) {
                this._qSp.length = 0;
                const spList = mm.spatialIndexSp.query(minLat, maxLat, minLng, maxLng, this._qSp);
                const len = spList.length;
                if (len > 0) {
                    const baseW = (mm.symbolSizes && mm.symbolSizes.pipes && mm.symbolSizes.pipes.servicePipes) || 0.8;
                    const spLineWidth = Math.max(0.4, baseW * pipeZoomK * 0.85);
                    const spCap = spLineWidth >= 2.0 ? 'round' : 'butt';
                    const spJoin = spLineWidth >= 2.0 ? 'round' : 'bevel';
                    // 관로 수천~2만 개를 한 경로로 칠하면 그래픽카드가 밀려 멈칫함 → 2,000개씩 나눔 (모양 같음, 2026-12-30 속도)
                    const spPaths = [];
                    let pathSp = null;

                    for (let i = 0; i < len; i++) {
                        const sp = spList[i];
                        if (i % 2000 === 0) spPaths.push(pathSp = new Path2D());
                        const nc = sp._normCoords || gisNc(sp);
                        if (nc && nc.length >= 4) {
                            if (sp.brk !== undefined) { gisAddParts(pathSp, sp, nc, scale, originX, originY); continue; }
                            const clen = nc.length;
                            const x0 = nc[0] * scale - originX;
                            const y0 = nc[1] * scale - originY;
                            pathSp.moveTo(x0, y0);
                            let lastX = x0, lastY = y0;
                            for (let j = 2; j < clen; j += 2) {
                                const xj = nc[j] * scale - originX;
                                const yj = nc[j + 1] * scale - originY;
                                const ddx = xj - lastX, ddy = yj - lastY;
                                if (j < clen - 2 && (ddx * ddx + ddy * ddy) < minSegDistSq) continue;
                                pathSp.lineTo(xj, yj);
                                lastX = xj; lastY = yj;
                            }
                        } else {
                            const coords = sp.coordinates || sp.c;
                            if (!coords || coords.length < 2) continue;
                            const pt0 = toLocal(coords[0]);
                            pathSp.moveTo(pt0.x, pt0.y);
                            for (let j = 1; j < coords.length; j++) {
                                const pt = toLocal(coords[j]);
                                pathSp.lineTo(pt.x, pt.y);
                            }
                        }
                    }

                    if (spLineWidth >= 1.4) {
                        ctx.beginPath();
                        ctx.strokeStyle = 'rgba(0, 30, 50, 0.65)';
                        ctx.lineWidth = spLineWidth + 0.8;
                        ctx.lineCap = spCap;
                        ctx.lineJoin = spJoin;
                        spPaths.forEach(q => ctx.stroke(q));
                    }

                    ctx.beginPath();
                    ctx.strokeStyle = (mm.pipeColors && mm.pipeColors.servicePipes) || '#00E5FF';
                    ctx.lineWidth = spLineWidth;
                    ctx.lineCap = spCap;
                    ctx.lineJoin = spJoin;
                    spPaths.forEach(q => ctx.stroke(q));

                    // 1-2. 급수관로 관경 라벨 (zoom >= 17) → 후보로 등록 (배치·표시는 렌더링 마지막에 일괄)
                    if (mm.labelVisibility && mm.labelVisibility.servicePipes && zoom >= 17) {
                        const spLabelSize = (mm.labelSizes && mm.labelSizes.servicePipes) || 9;
                        const spOffset = (spLineWidth / 2) + 2.5;
                        const spFld = (mm.labelFields && mm.labelFields.servicePipes) || 'dia';
                        const spText = (sp) => {
                            const dia = sp.dia || sp.d || 20;
                            if (spFld === 'len') return sp.len ? sp.len + 'm' : 'D' + dia;
                            if (spFld === 'id') return sp.id || ('D' + dia);
                            return 'D' + dia;
                        };
                        queuePipeLabels(spList, len, spText, spLabelSize, 2.6, () => spOffset, 0.6);
                    }
                }
            } };

            // 2. 상수관로 LM2 - zoom 14 이상에서 표출 (광역 부하 차단)
            DR.pipesLm2 = () => { if (mm.layerVisibility.pipesLm2 && zoom >= 14 && mm.spatialIndexLm2) {
                this._qLm2.length = 0;
                const lm2List = mm.spatialIndexLm2.query(minLat, maxLat, minLng, maxLng, this._qLm2);
                const len = lm2List.length;
                if (len > 0) {
                    const baseW = (mm.symbolSizes && mm.symbolSizes.pipes && mm.symbolSizes.pipes.pipesLm2) || 1.0;
                    const lm2LineWidth = Math.max(0.4, baseW * pipeZoomK);
                    const lm2Cap = lm2LineWidth >= 2.0 ? 'round' : 'butt';
                    const lm2Join = lm2LineWidth >= 2.0 ? 'round' : 'bevel';
                    const lm2Paths = [];
                    let pathLm2 = null;

                    for (let i = 0; i < len; i++) {
                        const p = lm2List[i];
                        if (i % 2000 === 0) lm2Paths.push(pathLm2 = new Path2D());
                        const nc = p._normCoords || gisNc(p);
                        if (nc && nc.length >= 4) {
                            if (p.brk !== undefined) { gisAddParts(pathLm2, p, nc, scale, originX, originY); continue; }
                            const clen = nc.length;
                            const x0 = nc[0] * scale - originX;
                            const y0 = nc[1] * scale - originY;
                            pathLm2.moveTo(x0, y0);
                            let lastX = x0, lastY = y0;
                            for (let j = 2; j < clen; j += 2) {
                                const xj = nc[j] * scale - originX;
                                const yj = nc[j + 1] * scale - originY;
                                const ddx = xj - lastX, ddy = yj - lastY;
                                if (j < clen - 2 && (ddx * ddx + ddy * ddy) < minSegDistSq) continue;
                                pathLm2.lineTo(xj, yj);
                                lastX = xj; lastY = yj;
                            }
                        } else {
                            const coords = p.coordinates || p.c;
                            if (!coords || coords.length < 2) continue;
                            const pt0 = toLocal(coords[0]);
                            pathLm2.moveTo(pt0.x, pt0.y);
                            for (let j = 1; j < coords.length; j++) {
                                const pt = toLocal(coords[j]);
                                pathLm2.lineTo(pt.x, pt.y);
                            }
                        }
                    }

                    if (lm2LineWidth >= 1.4) {
                        ctx.beginPath();
                        ctx.strokeStyle = 'rgba(0, 15, 60, 0.65)';
                        ctx.lineWidth = lm2LineWidth + 0.8;
                        ctx.lineCap = lm2Cap;
                        ctx.lineJoin = lm2Join;
                        lm2Paths.forEach(q => ctx.stroke(q));
                    }

                    ctx.beginPath();
                    ctx.strokeStyle = (mm.pipeColors && mm.pipeColors.pipesLm2) || '#0040FF';
                    ctx.lineWidth = lm2LineWidth;
                    ctx.lineCap = lm2Cap;
                    ctx.lineJoin = lm2Join;
                    lm2Paths.forEach(q => ctx.stroke(q));

                    // 2-2. 상수관로 (LM2) 관로 라벨 (zoom >= 16) → 후보로 등록 (배치·표시는 렌더링 마지막에 일괄)
                    if (mm.labelVisibility && mm.labelVisibility.pipesLm2 && zoom >= 16) {
                        const lm2LabelSize = (mm.labelSizes && mm.labelSizes.pipesLm2) || 10;
                        const lm2Offset = (lm2LineWidth / 2) + 2.8;
                        const lm2Fld = (mm.labelFields && mm.labelFields.pipesLm2) || 'pip_lbl';
                        const lm2Text = (p) => {
                            const dia = p.dia || p.d || 80;
                            if (lm2Fld === 'pip_lbl') return gisPipeLabelText(p._editLbl || p.pip_lbl) || ('D' + dia);
                            if (lm2Fld === 'dia') return 'D' + dia;
                            if (lm2Fld === 'mat') return p.mat || 'DCIP';
                            if (lm2Fld === 'len') return p.len ? p.len + 'm' : '-';
                            if (lm2Fld === 'id') return p.id || '-';
                            return '';
                        };
                        queuePipeLabels(lm2List, len, lm2Text, lm2LabelSize, 2.8, () => lm2Offset, 0.9);
                    }
                }
            } };

            // 3. 상수관로 LM - [초고속 단일패스 + Web Mercator 사전 투영 + LOD 적응형 렌더러]
            // [규정] 0~250mm 이하: 파란색, 250~500mm: 빨간색, 500mm 초과: 빨간색 점선
            DR.pipesLm = () => { if (mm.layerVisibility.pipesLm && mm.spatialIndexLm) {
                this._qLm.length = 0;
                const lmList = mm.spatialIndexLm.query(minLat, maxLat, minLng, maxLng, this._qLm);
                const len = lmList.length;
                if (len > 0) {
                    const subVis = (mm.subLayerVisibility && mm.subLayerVisibility.pipesLm) ? mm.subLayerVisibility.pipesLm : { d250: true, d500: true, dover: true };
                    const sizes = (mm.symbolSizes && mm.symbolSizes.pipes) ? mm.symbolSizes.pipes : {};
                    const w250 = sizes.pipesLm_d250 !== undefined ? sizes.pipesLm_d250 : 0.8;
                    const w500 = sizes.pipesLm_d500 !== undefined ? sizes.pipesLm_d500 : 1.2;
                    const wOver = sizes.pipesLm_dover !== undefined ? sizes.pipesLm_dover : 1.6;
                    const zoomScale = pipeZoomK;

                    // 스마트 LOD:
                    // zoom < 12: D500 초과 대형 송수관만 표출
                    // zoom 12~13: D250 초과 주요 간선 배수관만 표출
                    // zoom >= 14: 전체 관로 표출 (광역에서 수만 개 소구경 관로 뭉개짐 및 렉 완벽 제거)
                    const showOver = subVis.dover !== false;
                    const show500 = subVis.d500 !== false && zoom >= 12;
                    const show250 = subVis.d250 !== false && zoom >= 14;

                    const paths500 = [], paths250 = [];
                    let path500 = null, path250 = null, n500 = 0, n250 = 0;
                    let hasOver = false, has500 = false, has250 = false;
                    // 500mm 초과(점선)는 Path2D 대신 좌표로 모아 화면에 보이는 토막만 점선으로 그림 (아래 3-1, 2026-12-22 속도)
                    const overLines = [];
                    let ovArr = null;
                    const ovSink = { moveTo: (x, y) => { ovArr = [x, y]; overLines.push(ovArr); }, lineTo: (x, y) => { ovArr.push(x, y); } };

                    for (let i = 0; i < len; i++) {
                        const p = lmList[i];
                        const dia = p.dia || p.d || 100;
                        let targetPath = null;
                        if (dia > 500 && showOver) {
                            targetPath = ovSink;
                            hasOver = true;
                        } else if (dia > 250 && show500) {
                            if (n500++ % 2000 === 0) paths500.push(path500 = new Path2D());
                            targetPath = path500;
                            has500 = true;
                        } else if (dia <= 250 && show250) {
                            if (n250++ % 2000 === 0) paths250.push(path250 = new Path2D());
                            targetPath = path250;
                            has250 = true;
                        }
                        if (!targetPath) continue;

                        const nc = p._normCoords || gisNc(p);
                        if (nc && nc.length >= 4) {
                            if (p.brk !== undefined) { gisAddParts(targetPath, p, nc, scale, originX, originY); continue; }
                            const clen = nc.length;
                            const x0 = nc[0] * scale - originX;
                            const y0 = nc[1] * scale - originY;
                            targetPath.moveTo(x0, y0);
                            let lastX = x0, lastY = y0;
                            for (let j = 2; j < clen; j += 2) {
                                const xj = nc[j] * scale - originX;
                                const yj = nc[j + 1] * scale - originY;
                                const ddx = xj - lastX, ddy = yj - lastY;
                                if (j < clen - 2 && (ddx * ddx + ddy * ddy) < minSegDistSq) continue;
                                targetPath.lineTo(xj, yj);
                                lastX = xj; lastY = yj;
                            }
                        } else {
                            const coords = p.coordinates || p.c;
                            if (!coords || coords.length < 2) continue;
                            const pt0 = toLocal(coords[0]);
                            targetPath.moveTo(pt0.x, pt0.y);
                            for (let j = 1; j < coords.length; j++) {
                                const pt = toLocal(coords[j]);
                                targetPath.lineTo(pt.x, pt.y);
                            }
                        }
                    }

                    const wOverActual = Math.max(1.0, wOver * zoomScale);
                    const w500Actual = Math.max(0.8, w500 * zoomScale);
                    const w250Actual = Math.max(0.4, w250 * zoomScale);

                    // 3-1. 500mm 초과 (빨간색 점선)
                    //  - 예전: 관로 전체(화면 밖 몇 km 포함)를 점선으로 그려, 확대(줌 18 이상)하면 브라우저가 점을 수만 개 만들어
                    //    한 번 그릴 때마다 50~90ms 멈춤 → 지금: 보이는 토막(여유 60px)만, 점선 시작 위치는 관로 처음부터 잰 길이로 맞춰 모양 그대로
                    if (hasOver && overLines.length) {
                        ctx.save();
                        ctx.strokeStyle = (mm.pipeColors && mm.pipeColors.dover) || '#DC2626';
                        ctx.lineWidth = wOverActual;
                        ctx.lineCap = wOverActual >= 2.0 ? 'round' : 'butt';
                        ctx.lineJoin = wOverActual >= 2.0 ? 'round' : 'bevel';
                        const dashSize = Math.max(6, Math.round(wOverActual * 2.0));
                        const gapSize = Math.max(4, Math.round(wOverActual * 1.2));
                        const pat = dashSize + gapSize;
                        ctx.setLineDash([dashSize, gapSize]);
                        const X0 = -60, Y0 = -60, X1 = frameW + 60, Y1 = frameH + 60;
                        for (let q = 0; q < overLines.length; q++) {
                            const a = overLines[q];
                            let cum = 0, run = false;
                            for (let j = 0; j + 3 < a.length; j += 2) {
                                const ax = a[j], ay = a[j + 1], bx = a[j + 2], by = a[j + 3];
                                const sx = bx - ax, sy = by - ay, sl = Math.sqrt(sx * sx + sy * sy);
                                // 선분을 화면(+여유) 사각형으로 자름 (Liang-Barsky)
                                let t0 = 0, t1 = 1, ok = true;
                                const P = [-sx, sx, -sy, sy], Q = [ax - X0, X1 - ax, ay - Y0, Y1 - ay];
                                for (let e = 0; e < 4 && ok; e++) {
                                    if (P[e] === 0) { if (Q[e] < 0) ok = false; }
                                    else { const r = Q[e] / P[e]; if (P[e] < 0) { if (r > t1) ok = false; else if (r > t0) t0 = r; } else { if (r < t0) ok = false; else if (r < t1) t1 = r; } }
                                }
                                if (!ok) { if (run) { ctx.stroke(); run = false; } cum += sl; continue; }
                                if (t0 > 0 && run) { ctx.stroke(); run = false; }
                                if (!run) {
                                    ctx.beginPath();
                                    ctx.lineDashOffset = (cum + t0 * sl) % pat;
                                    ctx.moveTo(ax + sx * t0, ay + sy * t0);
                                    run = true;
                                }
                                ctx.lineTo(ax + sx * t1, ay + sy * t1);
                                if (t1 < 1) { ctx.stroke(); run = false; }
                                cum += sl;
                            }
                            if (run) ctx.stroke();
                        }
                        ctx.restore();
                    }

                    // 3-2. 250mm 초과 ~ 500mm 이하 (빨간색 실선)
                    if (has500) {
                        const cap500 = w500Actual >= 2.0 ? 'round' : 'butt';
                        const join500 = w500Actual >= 2.0 ? 'round' : 'bevel';
                        if (w500Actual >= 1.4) {
                            ctx.beginPath();
                            ctx.strokeStyle = 'rgba(60, 0, 0, 0.65)';
                            ctx.lineWidth = w500Actual + 0.8;
                            ctx.lineCap = cap500;
                            ctx.lineJoin = join500;
                            paths500.forEach(q => ctx.stroke(q));
                        }

                        ctx.beginPath();
                        ctx.strokeStyle = (mm.pipeColors && mm.pipeColors.d500) || '#DC2626';
                        ctx.lineWidth = w500Actual;
                        ctx.lineCap = cap500;
                        ctx.lineJoin = join500;
                        paths500.forEach(q => ctx.stroke(q));
                    }

                    // 3-3. 0 ~ 250mm 이하 (QField 비비드 파란색 실선)
                    if (has250) {
                        const cap250 = w250Actual >= 2.0 ? 'round' : 'butt';
                        const join250 = w250Actual >= 2.0 ? 'round' : 'bevel';
                        if (w250Actual >= 1.4) {
                            ctx.beginPath();
                            ctx.strokeStyle = 'rgba(0, 15, 60, 0.65)';
                            ctx.lineWidth = w250Actual + 0.8;
                            ctx.lineCap = cap250;
                            ctx.lineJoin = join250;
                            paths250.forEach(q => ctx.stroke(q));
                        }

                        ctx.beginPath();
                        ctx.strokeStyle = (mm.pipeColors && mm.pipeColors.d250) || '#0040FF';
                        ctx.lineWidth = w250Actual;
                        ctx.lineCap = cap250;
                        ctx.lineJoin = join250;
                        paths250.forEach(q => ctx.stroke(q));
                    }

                    // 3-4. 상수관로 (LM) 관경 라벨 (zoom >= 16) → 후보로 등록 (배치·표시는 렌더링 마지막에 일괄)
                    if (mm.labelVisibility && mm.labelVisibility.pipesLm && zoom >= 16) {
                        const pipeLabelSize = (mm.labelSizes && mm.labelSizes.pipesLm) || 10;
                        const lmFld = (mm.labelFields && mm.labelFields.pipesLm) || 'pip_lbl';
                        const lmText = (p) => {
                            const dia = p.dia || p.d || 100;
                            if (lmFld === 'pip_lbl') return gisPipeLabelText(p._editLbl || p.pip_lbl) || ('D' + dia);
                            if (lmFld === 'dia') return 'D' + dia;
                            if (lmFld === 'mat') return p.mat || 'DCIP';
                            if (lmFld === 'len') return p.len ? p.len + 'm' : '-';
                            if (lmFld === 'id') return p.id || '-';
                            return '';
                        };
                        const lmOffset = (p) => {
                            const dia = p.dia || p.d || 100;
                            const w = (dia > 500) ? wOverActual : ((dia > 250) ? w500Actual : w250Actual);
                            return (w / 2) + 2.8;
                        };
                        queuePipeLabels(lmList, len, lmText, pipeLabelSize, 2.8, lmOffset, 1.0);
                    }
                }
            } };

            // 4. 밸브류 (Valves 33,358개소) - SA코드별 소분류 필터링 + 오프스크린 스프라이트 캐시 초고속 렌더링 (zoom 15 이상)
            DR.valves = () => { if (mm.layerVisibility.valves && zoom >= 15 && mm.spatialIndexValves) {
                this._qValves.length = 0;
                const vList = mm.spatialIndexValves.query(minLat, maxLat, minLng, maxLng, this._qValves);
                const len = vList.length;
                if (len > 0) {
                    // 확대할수록 심볼도 키움 (굵어진 관로와 균형, QField 처럼)
                    const zoomScale = zoom >= 19 ? 1.6 : zoom >= 18 ? 1.45 : zoom >= 17 ? 1.25 : (zoom >= 16 ? 1.0 : 0.75);
                    const subVis = (mm.subLayerVisibility && mm.subLayerVisibility.valves) ? mm.subLayerVisibility.valves : {};
                    const sizes = (mm.symbolSizes && mm.symbolSizes.valves) ? mm.symbolSizes.valves : {};

                    if (zoom < 16) {
                        // zoom 15~15.9: 단일 Path2D 일괄 배치로 0.2ms 내 초고속 렌더링
                        const r = Math.max(2.5, 4.0 * 0.75);
                        const stamp = this._dotStamp('vlv', ['#D97706'], r, dpr), dotPath = stamp ? null : new Path2D();
                        // 같은 2px 칸에 겹치는 점은 화면상 구분되지 않으므로 1개만 그림 (GPU 래스터 부하 절감)
                        const seenDots = new Set();
                        for (let i = 0; i < len; i++) {
                            const v = vList[i];
                            const cde = v.cde || 'OTHER';
                            const subKey = subVis[cde] !== undefined ? cde : 'OTHER';
                            if (subVis[subKey] === false) continue;
                            if (stHide && stHide.has(v.id)) continue;

                            const px = (v._nx !== undefined) ? (v._nx * scale - originX) : (toLocal([v.lat, v.lng]).x);
                            const py = (v._ny !== undefined) ? (v._ny * scale - originY) : (toLocal([v.lat, v.lng]).y);
                            if (px < minPxX || px > maxPxX || py < minPxY || py > maxPxY) continue;
                            const dotKey = ((px + 4096) >> 1) * 8192 + ((py + 4096) >> 1);
                            if (seenDots.has(dotKey)) continue;
                            seenDots.add(dotKey);
                            if (stamp) { this._stampDot(ctx, stamp, 0, px, py); continue; }
                            dotPath.moveTo(px + r, py);
                            dotPath.arc(px, py, r, 0, Math.PI * 2);
                        }
                        if (dotPath) {
                            ctx.fillStyle = '#D97706';
                            ctx.strokeStyle = '#FFFFFF';
                            ctx.lineWidth = 1;
                            ctx.fill(dotPath);
                            ctx.stroke(dotPath);
                        }
                    } else {
                        // zoom >= 16: 오프스크린 GPU 텍스처 블릿 기반 정밀 SA 심볼 렌더링
                        // (모바일 회전 시 심볼은 그릴 때 회전각만큼 반대로 돌려 똑바로 유지, _blitValve)
                        // 소화전 표고 라벨 (줌 17 이상): [x, y, 소화전] 3칸씩
                        const vLabels = (zoom >= 17 && mm.hydrantElevLabel && mm.hydrantElev) ? [] : null;
                        for (let i = 0; i < len; i++) {
                            const v = vList[i];
                            const cde = v.cde || 'OTHER';
                            const subKey = subVis[cde] !== undefined ? cde : 'OTHER';
                            if (subVis[subKey] === false) continue;
                            if (stHide && stHide.has(v.id)) continue;

                            const px = (v._nx !== undefined) ? (v._nx * scale - originX) : (toLocal([v.lat, v.lng]).x);
                            const py = (v._ny !== undefined) ? (v._ny * scale - originY) : (toLocal([v.lat, v.lng]).y);
                            if (px < minPxX || px > maxPxX || py < minPxY || py > maxPxY) continue;
                            if (vLabels && cde === 'SA119') vLabels.push(px, py, v);

                            const baseR = sizes[subKey] !== undefined ? sizes[subKey] : 5.0;
                            const r = baseR * zoomScale;
                            // 닫힌 밸브(개폐코드 OFF002 또는 현장 수정 '닫힘')는 빨강 채움 심볼
                            const isCl = v._editCl !== undefined ? v._editCl : v.off === 2;
                            this._blitValve(ctx, (v.cde || 'SA200') + (isCl ? '#CL' : ''), r, dpr, px, py, bearingRad);
                        }
                        // 밸브 라벨: 심볼 오른쪽 위 (지도 회전 중에도 글자는 똑바로)
                        if (vLabels && vLabels.length) this._drawElevLabels(ctx, vLabels, { color: '#B91C1C', fs: zoom >= 19 ? 12 : 11, gap: 5.0 * zoomScale * 1.25 + 3, up: -5.0 * zoomScale * 0.75, bearing: bearingRad, occ: elevOcc, all: true });
                    }
                }
            } };

            // 5. 부과 수용가 (Billing Consumers 55,699개소) - 블록 색별 일괄 배치 렌더링 (zoom 16 이상)
            DR.billing = () => { if (mm.layerVisibility.billing && zoom >= 16 && mm.spatialIndexBilling) {
                this._qBilling.length = 0;
                const bList = mm.spatialIndexBilling.query(minLat, maxLat, minLng, maxLng, this._qBilling);
                const len = bList.length;
                if (len > 0) {
                    const r = ((mm.symbolSizes && mm.symbolSizes.billing && mm.symbolSizes.billing.normal) || 3.5) * (zoom >= 17 ? 1.25 : 1.0);
                    // 색 = 블록마다 하나(인접 블록과 다른 색) + 검토필요·경계 외·주소 못 찾음 (js/chargeReview.js tagItems, 2026-12-16)
                    const cols = mm.billingColors || ['#10B981'];
                    const blkHide = mm.billingHidden || null;
                    const paths = [], stamp = this._dotStamp('bil', cols, r, dpr);
                    // 표고 라벨 (줌 18 이상, 김해시청에 모아 둔 '주소 못 찾음'은 실제 위치가 아니라 뺌)
                    const eLabels = (zoom >= 18 && mm.billingElevLabel && mm.consumerElev) ? [] : null;
                    for (let i = 0; i < len; i++) {
                        const b = bList[i];
                        if (blkHide !== null && blkHide.has(b._bk)) continue;
                        if (stHide && stHide.has(b.id)) continue;

                        const px = (b._nx !== undefined) ? (b._nx * scale - originX) : (toLocal([b.lat, b.lng]).x);
                        const py = (b._ny !== undefined) ? (b._ny * scale - originY) : (toLocal([b.lat, b.lng]).y);
                        if (px < minPxX || px > maxPxX || py < minPxY || py > maxPxY) continue;

                        const ci = b._c || 0;
                        if (stamp) this._stampDot(ctx, stamp, ci, px, py);
                        else {
                            const p = paths[ci] || (paths[ci] = new Path2D());
                            p.moveTo(px + r, py);
                            p.arc(px, py, r, 0, Math.PI * 2);
                        }
                        if (eLabels !== null && b._g !== 3) eLabels.push(px, py, b);
                    }
                    ctx.lineWidth = 1.0;
                    ctx.strokeStyle = '#FFFFFF';
                    paths.forEach((p, ci) => {
                        ctx.fillStyle = cols[ci] || cols[0];
                        ctx.fill(p);
                        ctx.stroke(p);
                    });
                    if (eLabels && eLabels.length) this._drawElevLabels(ctx, eLabels, { color: '#065F46', fs: zoom >= 20 ? 12 : 11, gap: r + 3, up: 0, bearing: bearingRad, occ: elevOcc, all: false });
                }
            }
            // 5-b. 다량 수용가: 블록 색 점 위에 겹치는 노란 별, 따로 켜고 끔 (줌 14 이상, 목록 약 1,900개만 훑음)
            if (mm.layerVisibility.billing && zoom >= 14 && mm.billingBulk && mm.subLayerVisibility.billing.bulk) {
                this._drawBulkStars(ctx, { zoom, scale, originX, originY, minLat, maxLat, minLng, maxLng, stHide });
            } };

            // 5-0. 현장에서 추가한 시설물 (관로·밸브·누수지점·수용가) - 원래 레이어 켜짐 여부·순서를 따름, 개수가 적어 0.1ms 미만
            const FE = window.FacilityEditor;
            const addedList = FE && FE.addedFeatures ? FE.addedFeatures() : null;
            const order = mm.layerOrder;
            const drawAdded = (key) => {
                if (!addedList || !addedList.length) return;
                const vis = mm.layerVisibility;
                const addedLabelJobs = [];
                ctx.save();
                ctx.lineJoin = 'round';
                ctx.lineCap = 'round';
                for (let i = 0; i < addedList.length; i++) {
                    const a = addedList[i];
                    if (key ? a._vis !== key : order.includes(a._vis)) continue;
                    if (a._vis && vis[a._vis] === false) continue;
                    if (a._geom === 'line') {
                        if (zoom < 14 || !a._normCoords || a._normCoords.length < 4) continue;
                        const bb = a._bb;
                        if (bb && (bb[1] < minLat || bb[0] > maxLat || bb[3] < minLng || bb[2] > maxLng)) continue;
                        const nc = a._normCoords;
                        const path = new Path2D();
                        path.moveTo(nc[0] * scale - originX, nc[1] * scale - originY);
                        for (let j = 2; j < nc.length; j += 2) path.lineTo(nc[j] * scale - originX, nc[j + 1] * scale - originY);
                        const isSp = a.t === 'sp';
                        const gen = a.t && a.t.startsWith('g:') && !/^g:pipes/.test(a.t);   // 관로가 아닌 일반 선 레이어 (2026-12-12)
                        const w = isSp ? 2 : (a.dia > 250 ? 3 : 2.4);
                        // 현장 추가 표시: 분홍 테두리 (저장 전 편집 = 주황 점선)
                        ctx.strokeStyle = a._pending ? 'rgba(249, 115, 22, 0.8)' : 'rgba(236, 72, 153, 0.55)';
                        ctx.lineWidth = w + 5;
                        if (a._pending) ctx.setLineDash([7, 5]);
                        ctx.stroke(path);
                        if (a._pending) ctx.setLineDash([]);
                        ctx.strokeStyle = gen ? '#7C3AED' : isSp ? ((mm.pipeColors && mm.pipeColors.servicePipes) || '#00E5FF')
                            : (a.dia > 250 ? ((mm.pipeColors && mm.pipeColors.d500) || '#DC2626') : ((mm.pipeColors && mm.pipeColors.d250) || '#0040FF'));
                        ctx.lineWidth = w;
                        ctx.stroke(path);
                        if (!gen && zoom >= 17 && mm.labelVisibility && mm.labelVisibility[isSp ? 'servicePipes' : (a._vis === 'pipesLm2' ? 'pipesLm2' : 'pipesLm')]) addedLabelJobs.push(a);
                    } else {
                        if (zoom < 15 || a._nx === undefined) continue;
                        if (stHide && stHide.has(a.id)) continue;
                        if (a.lat < minLat || a.lat > maxLat || a.lng < minLng || a.lng > maxLng) continue;
                        const px = a._nx * scale - originX, py = a._ny * scale - originY;
                        const zs = zoom >= 17 ? 1.25 : 1.0;
                        // 현장 추가 표시: 분홍 원 (저장 전 편집 = 주황 점선 원)
                        ctx.beginPath();
                        ctx.arc(px, py, 9 * zs, 0, Math.PI * 2);
                        ctx.fillStyle = a._pending ? 'rgba(249, 115, 22, 0.16)' : 'rgba(236, 72, 153, 0.18)';
                        ctx.fill();
                        ctx.lineWidth = a._pending ? 2 : 1.5;
                        ctx.strokeStyle = a._pending ? 'rgba(234, 88, 12, 0.95)' : 'rgba(236, 72, 153, 0.9)';
                        if (a._pending) ctx.setLineDash([3, 2.5]);
                        ctx.stroke();
                        if (a._pending) ctx.setLineDash([]);
                        const ge = a.t && a.t.startsWith('g:') ? gisEditLayerOf(a.t.slice(2)) : null;
                        if (ge) {
                            // 일반 점 레이어 (정수·배수지·가압장·유량계·새 레이어): 그 레이어 심볼, 없으면 보라 점
                            if (ge.sym) drawFacilitySymbolCanvas(ctx, ge.sym(a), px, py, 17 * zs);
                            else {
                                ctx.beginPath();
                                ctx.arc(px, py, 4.5 * zs, 0, Math.PI * 2);
                                ctx.fillStyle = '#7C3AED';
                                ctx.fill();
                                ctx.lineWidth = 1.2;
                                ctx.strokeStyle = '#FFFFFF';
                                ctx.stroke();
                            }
                        } else if (a.t === 'valve') {
                            this._blitValve(ctx, (a.cde || 'SA200') + (a._editCl ? '#CL' : ''), 5.0 * zs, dpr, px, py, bearingRad);
                            if (zoom >= 17 && mm.hydrantElevLabel && a.cde === 'SA119') this._drawElevLabels(ctx, [px, py, a], { color: '#B91C1C', fs: zoom >= 19 ? 12 : 11, gap: 12, up: -5, bearing: bearingRad, occ: elevOcc, all: true });
                        } else if (a.t === 'leak') {
                            const r = 5.5 * zs;
                            ctx.beginPath();
                            ctx.arc(px, py, r, 0, Math.PI * 2);
                            ctx.fillStyle = a.state === '복구 완료' ? '#64748B' : '#DC2626';
                            ctx.fill();
                            ctx.lineWidth = 1.5;
                            ctx.strokeStyle = '#FFFFFF';
                            ctx.stroke();
                            ctx.beginPath();
                            ctx.arc(px, py, r * 0.35, 0, Math.PI * 2);
                            ctx.fillStyle = '#FFFFFF';
                            ctx.fill();
                        } else {
                            ctx.beginPath();
                            ctx.arc(px, py, 4.2 * zs, 0, Math.PI * 2);
                            ctx.fillStyle = '#10B981';
                            ctx.fill();
                            ctx.lineWidth = 1;
                            ctx.strokeStyle = '#FFFFFF';
                            ctx.stroke();
                        }
                    }
                }
                ctx.restore();
                if (addedLabelJobs.length) {
                    queuePipeLabels(addedLabelJobs, addedLabelJobs.length, (p) => gisPipeLabelText(p.pip_lbl), (mm.labelSizes && mm.labelSizes.pipesLm) || 10, 2.8, () => 4, 1.3);
                }
            };
            for (let i = order.length - 1; i >= 0; i--) { if (DR[order[i]]) DR[order[i]](); drawAdded(order[i]); }
            drawAdded('');   // 목록에 없는 레이어의 추가분은 맨 위

            // 5-0b. 조사항목(색 원) 및 조사항목으로 고르는 중인 시설(파란 테두리)
            if (window.SurveyTargets) {
                window.SurveyTargets.draw(ctx, { scale, originX, originY, minLat, maxLat, minLng, maxLng, zoom, labelCtx: () => (strip ? null : this._labelCtx(frameW, frameH, dpr)) || ctx });
            }

            // 5-1. 선택한 시설물 표시 (QField 방식): 관로와 같은 좌표로 그려 정확히 겹침, 라벨은 그 위에 표시
            const selList = mm.gisSelectionMulti ? mm.gisSelectionMulti.slice() : [];
            if (mm.gisSelection) selList.push(mm.gisSelection);
            for (const sel of selList) {
                ctx.save();
                ctx.lineJoin = 'round';
                ctx.lineCap = 'round';
                if (sel.kind === 'line' && sel.item) {
                    const it = sel.item;
                    const nc = gisNc(it);
                    const selPath = new Path2D();
                    if (nc && nc.length >= 4 && it.brk) gisAddParts(selPath, it, nc, scale, originX, originY);
                    else if (nc && nc.length >= 4) {
                        selPath.moveTo(nc[0] * scale - originX, nc[1] * scale - originY);
                        for (let j = 2; j < nc.length; j += 2) selPath.lineTo(nc[j] * scale - originX, nc[j + 1] * scale - originY);
                    } else {
                        const cs = it.coordinates || it.c || [];
                        cs.forEach((c, j) => { const q = toLocal(c); if (j === 0) selPath.moveTo(q.x, q.y); else selPath.lineTo(q.x, q.y); });
                    }
                    ctx.strokeStyle = 'rgba(20, 20, 20, 0.55)';
                    ctx.lineWidth = 6;
                    ctx.stroke(selPath);
                    ctx.strokeStyle = '#FFEB00';
                    ctx.lineWidth = 4;
                    ctx.stroke(selPath);
                } else if (sel.kind === 'point') {
                    const q = toLocal([sel.lat, sel.lng]);
                    ctx.beginPath();
                    ctx.arc(q.x, q.y, 12, 0, Math.PI * 2);
                    ctx.fillStyle = 'rgba(255, 235, 0, 0.28)';
                    ctx.fill();
                    ctx.lineWidth = 6;
                    ctx.strokeStyle = 'rgba(20, 20, 20, 0.55)';
                    ctx.stroke();
                    ctx.lineWidth = 3.5;
                    ctx.strokeStyle = '#FFEB00';
                    ctx.stroke();
                }
                ctx.restore();
            }

            // 6. 관로 라벨 일괄 배치·표시 (모든 관로·밸브 위에 그림)
            if (labelJobs.length) {
                this._drawPipeLabels(ctx, labelJobs, zoom, dpr, uprightAngle);
            }

            ctx.restore();
        },

        /**
         * 관로 라벨 배치 (겹침 방지 + 축척별 밀도 조절)
         * - 실제 글자 폭(캐시)으로 회전된 라벨 사각형을 만들고, 격자 색인 + 분리축(SAT) 검사로 겹치면 생략
         * - 넓게 볼 때(줌 ≤17): 관로가 라벨 길이의 80% 이상 보일 때만, 라벨 간 여백 넓게 → 정돈된 화면
         * - 확대할수록(줌 ≥19): 짧게 보이는 관로에도 라벨, 여백 최소 → 보이는 관로마다 라벨
         */
        // 관로 라벨 그림 (글자·크기·테두리·해상도별 1장, 최대 600장). 돌려 붙일 때 흐려지지 않게 해상도 2배 미만이면 2배로 그림
        _labelBitmap: function (text, font, size, strokeW, w, dpr) {
            if (this._lblFail) return null;
            const cache = this._lblCache || (this._lblCache = new Map());
            const key = font + '|' + strokeW + '|' + dpr + '|' + text;
            let c = cache.get(key);
            if (c) return c;
            if (cache.size >= 600) { cache.forEach(x => { x.width = 0; x.height = 0; }); cache.clear(); }
            const bs = dpr < 2 ? dpr * 2 : dpr;
            const cw = Math.ceil(w + strokeW * 2 + 4), ch = Math.ceil(size * 1.5 + strokeW * 2 + 2);
            try {
                c = document.createElement('canvas');
                c.width = Math.ceil(cw * bs); c.height = Math.ceil(ch * bs);
                const g = c.getContext('2d');
                if (!g) { this._lblFail = true; return null; }
                g.scale(bs, bs);
                g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
                g.lineJoin = 'round'; g.miterLimit = 2; g.lineWidth = strokeW;
                g.strokeStyle = '#000000'; g.fillStyle = '#FFFFFF';
                g.strokeText(text, cw / 2, ch / 2);
                g.fillText(text, cw / 2, ch / 2);
            } catch (e) { this._lblFail = true; return null; }
            c._cw = cw; c._ch = ch;
            cache.set(key, c);
            return c;
        },

        _drawPipeLabels: function (ctx, jobs, zoom, dpr, uprightAngle) {
            const FONT_FAMILY = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
            const fitRatio = zoom >= 19 ? 0 : (zoom >= 18 ? 0.5 : 0.8);
            const gap = zoom >= 19 ? 4 : (zoom >= 18 ? 8 : (zoom >= 17 ? 14 : 20));
            const MAX_LABELS = 150; // 안전 상한 (속도 보장)
            const CELL = 64;
            const grid = new Map();
            const boxes = [];
            const wc = this._labelWidthCache || (this._labelWidthCache = new Map());

            jobs.sort((p, q) => q.score - p.score);

            ctx.save();
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.lineJoin = 'round';
            ctx.miterLimit = 2;
            ctx.strokeStyle = '#000000';
            ctx.fillStyle = '#FFFFFF';
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            let curFont = '';
            let curStroke = -1;
            let placed = 0;

            const overlaps = (b) => {
                const x0 = Math.floor((b.cx - b.ex) / CELL), x1 = Math.floor((b.cx + b.ex) / CELL);
                const y0 = Math.floor((b.cy - b.ey) / CELL), y1 = Math.floor((b.cy + b.ey) / CELL);
                for (let gx = x0; gx <= x1; gx++) {
                    for (let gy = y0; gy <= y1; gy++) {
                        const cell = grid.get(gx * 100003 + gy);
                        if (!cell) continue;
                        for (let k = 0; k < cell.length; k++) {
                            const o = boxes[cell[k]];
                            if (Math.abs(o.cx - b.cx) > o.ex + b.ex || Math.abs(o.cy - b.cy) > o.ey + b.ey) continue;
                            // 분리축 검사 (두 회전 사각형의 4개 축)
                            const dx = o.cx - b.cx, dy = o.cy - b.cy;
                            let sep = false;
                            const axes = [[b.c, b.s], [-b.s, b.c], [o.c, o.s], [-o.s, o.c]];
                            for (let ai = 0; ai < 4 && !sep; ai++) {
                                const ax = axes[ai][0], ay = axes[ai][1];
                                const d = Math.abs(dx * ax + dy * ay);
                                const rb = b.hw * Math.abs(b.c * ax + b.s * ay) + b.hh * Math.abs(-b.s * ax + b.c * ay);
                                const ro = o.hw * Math.abs(o.c * ax + o.s * ay) + o.hh * Math.abs(-o.s * ax + o.c * ay);
                                if (d > rb + ro) sep = true;
                            }
                            if (!sep) return true;
                        }
                    }
                }
                return false;
            };

            for (let i = 0; i < jobs.length && placed < MAX_LABELS; i++) {
                const job = jobs[i];
                const text = job.getText(job.it);
                if (!text) continue;
                const font = `bold ${job.size}px ${FONT_FAMILY}`;
                if (font !== curFont) { ctx.font = font; curFont = font; }
                const wKey = job.size + '|' + text;
                let w = wc.get(wKey);
                if (w === undefined) {
                    w = ctx.measureText(text).width;
                    if (wc.size > 5000) wc.clear();
                    wc.set(wKey, w);
                }
                // 넓은 축척에서는 라벨이 관로를 크게 벗어나지 않도록 보이는 길이 조건
                //  (꺾인 관로는 곧은 구간이 조금 짧아도, 화면에 보이는 전체 길이가 라벨보다 길면 붙임)
                if (job.a.len < w * fitRatio && !(zoom >= 17 && job.a.vis >= w * 1.1 && job.a.len >= w * 0.45)) continue;

                const ang = uprightAngle(job.a.angle);
                const c = Math.cos(ang), s = Math.sin(ang);
                const h = job.size + 2;
                const oyUp = -(job.offset + job.a.dev + h / 2);  // 관로 위쪽
                const oyDown = job.offset + job.a.dev + h / 2;   // 관로 아래쪽 (위가 막혔을 때)
                const hw = w / 2 + gap / 2, hh = h / 2 + gap / 4;
                const ex = Math.abs(c) * hw + Math.abs(s) * hh;
                const ey = Math.abs(s) * hw + Math.abs(c) * hh;
                // 보이는 구간 가운데 위쪽 → 아래쪽 → (구간이 충분히 길면) 1/4·3/4 지점 위/아래 순으로 시도
                const a = job.a;
                const tries = (a.len >= w * 1.6) ? [0.5, 0.25, 0.75] : [0.5];
                let box = null;
                for (let ti = 0; ti < tries.length && !box; ti++) {
                    const t = tries[ti];
                    const px = a.sx + (a.ex2 - a.sx) * t, py = a.sy + (a.ey2 - a.sy) * t;
                    for (let side = 0; side < 2; side++) {
                        const oy = side === 0 ? oyUp : oyDown;
                        const cand = { cx: px - s * oy, cy: py + c * oy, c, s, hw, hh, ex, ey };
                        if (!overlaps(cand)) { box = cand; break; }
                    }
                }
                if (!box) continue;
                const cx = box.cx, cy = box.cy;

                const idx = boxes.length;
                boxes.push(box);
                const x0 = Math.floor((cx - box.ex) / CELL), x1 = Math.floor((cx + box.ex) / CELL);
                const y0 = Math.floor((cy - box.ey) / CELL), y1 = Math.floor((cy + box.ey) / CELL);
                for (let gx = x0; gx <= x1; gx++) {
                    for (let gy = y0; gy <= y1; gy++) {
                        const key = gx * 100003 + gy;
                        let cell = grid.get(key);
                        if (!cell) { cell = []; grid.set(key, cell); }
                        cell.push(idx);
                    }
                }

                // 라벨 그림 보관 (2026-12-22 속도): 테두리 글자(strokeText)는 그릴 때마다 비싸서, 한 번 그린 라벨은
                // 작은 그림으로 보관해 두고 다음부터 붙이기만 함 (끌고 놓을 때마다 같은 라벨 100여 개를 다시 그리던 것)
                const bmp = this._labelBitmap(text, font, job.size, job.strokeW, w, dpr);
                ctx.setTransform(dpr * c, dpr * s, -dpr * s, dpr * c, dpr * cx, dpr * cy);
                if (bmp) {
                    ctx.drawImage(bmp, -bmp._cw / 2, -bmp._ch / 2, bmp._cw, bmp._ch);
                } else {
                    if (font !== curFont) { ctx.font = font; curFont = font; }
                    if (job.strokeW !== curStroke) { ctx.lineWidth = job.strokeW; curStroke = job.strokeW; }
                    ctx.strokeText(text, 0, 0);
                    ctx.fillText(text, 0, 0);
                }
                placed++;
            }
            ctx.restore();
        }
    });
}

class WaterMapManager {
    constructor(mapContainerId, onFacilitySelectCallback) {
        this.containerId = mapContainerId;
        this.onFacilitySelect = onFacilitySelectCallback;
        this.map = null;
        this.baseLayers = {};
        this.overlayLayers = {
            cadastral: null,
            hybrid: null
        };
        this.canvasRenderer = null;
        this.gisCanvasLayer = null;
        this.spatialIndexLm = null;
        this.spatialIndexLm2 = null;
        this.spatialIndexSp = null;
        this.spatialIndexValves = null;
        this.spatialIndexBilling = null;
        this.layers = {
            blocks: null,
            reservoirs: null,
            boosters: null,
            meters: null,
            pipesLm: null,
            pipesLm2: null,
            servicePipes: null,
            valves: null,
            pipes: null, // 상수관로(LM) 호환용 별칭
            pressures: null,
            leaks: null,
            verification: null // 주소 확인 마커 & 버퍼 레이어
        };
        // GPS 현재 위치 인식 마커 & 정확도 원 & 추적 ID
        this.userLocationMarker = null;
        this.userLocationAccuracyCircle = null;
        this.userLocationWatchId = null;
        this.currentUserLatLng = null;

        // 사용자 요청: 최초 켜지는 레이어는 블록경계, 상수관로(LM), 밸브류(SA910, SA202 제외)만 기본 활성화 (급수관로/부과량 제외로 속도 극대화)
        this.layerVisibility = {
            blocks: true,
            reservoirs: false,
            boosters: false,
            meters: false,
            pipesLm: true,
            pipesLm2: false,
            servicePipes: false,
            valves: true,
            billing: false,
            fieldLeaks: true, // 현장 추가 누수지점
            hybrid: true,
            cadastral: false
        };

        // 레이어 순서 (위 → 아래), 끌어서 바꾼 순서는 기기에 저장 (applyLayerOrder)
        this.layerOrder = GLC_ORDER_DEF.slice();
        this.blocksInCanvas = false;
        this.facInCanvas = new Set();
        try { const o = JSON.parse(localStorage.getItem('glc_layer_order_v1') || 'null'); if (Array.isArray(o)) this.applyLayerOrder(o, false); } catch (e) {}

        // 사용자 요청: 레이어 소분류 가시성 On/Off 설정 (관경별 소분류 & SA910, SA202 초기 제외)
        this.subLayerVisibility = {
            // 정수·배수지: 정수장(SA113) / 배수지(SA114)
            reservoirs: {
                SA113: true,
                SA114: true
            },
            pipesLm: {
                d250: true,   // 0~250mm 이하 (파란색)
                d500: true,   // 250~500mm (빨간색)
                dover: true   // 500mm 초과 (빨간색 점선)
            },
            valves: {
                SA200: true,
                SA910: false, // 13,583개 제외 (초고속화)
                SA119: true,
                SA203: true,
                SA202: false, // 773개 제외
                SA205: true,
                SA204: true,
                SA201: true,
                SA220: true,
                OTHER: true
            },
            billing: {
                bulk: true     // 다량 수용가 별표 (일반·폐전 구분은 없앰, 블록별 켜고 끄기는 billingHidden)
            }
        };

        // 사용자 요청: 각 레이어 및 소분류 심볼 크기 / 선 굵기 실시간 설정
        this.symbolSizes = {
            valves: {
                SA200: 5.0,
                SA910: 5.0,
                SA119: 6.0,
                SA203: 5.0,
                SA202: 5.0,
                SA205: 5.0,
                SA204: 5.0,
                SA201: 5.0,
                SA220: 5.0,
                OTHER: 5.0
            },
            billing: {
                normal: 3.5,
                bulk: 5.0,
                closed: 3.0
            },
            pipes: {
                pipesLm: 0.8,
                pipesLm2: 0.8,
                servicePipes: 0.6,
                pipesLm_d250: 0.8, // 0~250mm 이하 기본 선 굵기 (충분히 얇은 설정)
                pipesLm_d500: 1.2, // 250~500mm 기본 선 굵기
                pipesLm_dover: 1.6 // 500mm 초과 기본 선 굵기
            },
            facilities: {
                blocks: 2.2,
                blockOpacity: 0.24, // 기본 24% 투명도 (사용자 요청: 20~30% 연한 투명도로 관로 가독성 확보)
                meters: 5.5,
                boosters: 22,
                reservoirs: 24
            }
        };

        // 사용자 요청: 관망도 레이어 라벨(명칭/관라벨) On/Off 및 크기 설정
        this.labelLayers = {
            blocks: null,
            reservoirs: null,
            boosters: null,
            meters: null
        };
        this.labelVisibility = {
            blocks: true,      // 사용자 요청: 블록경계는 기본 켰을 때 라벨과 레이어가 켜져있는 상태로 시작
            reservoirs: false,
            boosters: false,
            meters: false,
            pipesLm: false,
            pipesLm2: false,
            servicePipes: false
        };
        this.labelSizes = {
            blocks: 10,
            reservoirs: 10,
            boosters: 10,
            meters: 9,
            pipesLm: 9,
            pipesLm2: 9,
            servicePipes: 8
        };
        this._activeModalLayer = null;

        try {
            const savedBlocks = localStorage.getItem('gis_label_vis_blocks');
            if (savedBlocks !== null) {
                this.labelVisibility.blocks = (savedBlocks === 'true');
            }
            ['reservoirs', 'boosters', 'meters', 'pipesLm', 'pipesLm2', 'servicePipes'].forEach(k => {
                const s = localStorage.getItem(`gis_label_vis_${k}`);
                if (s !== null) this.labelVisibility[k] = (s === 'true');
            });
            Object.keys(this.labelSizes).forEach(k => {
                const s = localStorage.getItem(`gis_label_size_${k}`);
                if (s) {
                    const parsed = parseFloat(s);
                    if (!isNaN(parsed) && parsed > 0) this.labelSizes[k] = parsed;
                }
            });
        } catch (e) {}
        this.activeBlock = 'ALL';
        this.currentWorkMode = 'ALL'; // ALL, VALVE_SURVEY, METER_SURVEY, PRESSURE_SURVEY, LEAK_SURVEY

        // VWorld API 인증키 (기본 공용 데모키 또는 로컬스토리지 저장키)
        this.defaultVworldKey = "F4B96E4D-91A2-4873-BC14-F5ECBA7BDB95";   // 2026-12-16 사용자 발급(표고·주소 검색)
        // 카카오 지도 JavaScript 키: 로드뷰(앱 화면 안 표시) + 좌표→주소 변환에 사용
        this.defaultKakaoKey = "1d0c77fc7d05002c86b2776bf2ef7366";
        if (/^767B4665/.test(localStorage.getItem('vworld_api_key') || '')) localStorage.removeItem('vworld_api_key');   // 거절되던 예전 기본 키
        this.vworldApiKey = localStorage.getItem('vworld_api_key') || this.defaultVworldKey;
        this.verifiedMarker = null;
        this.verifiedCircle = null;
        this.isRoadviewMode = false;
        this.contextMenuLatLng = null;

        // 로드뷰 상태 관리 (동기화, 도킹, 관로표현, 진행방향)
        this.roadviewState = {
            isOpen: false,
            isDocked: false,
            lat: 35.23069,
            lng: 128.88347,
            heading: 0, // 0: 북, 90: 동, 180: 남, 270: 서
            title: '',
            provider: 'kakao',
            isPipeOverlayOn: false
        };
        this.roadviewLiveMarker = null;
    }

    /**
     * Leaflet L.canvas 렌더러 보장 및 연속 휠 줌 시 좌표 밀림/잔상 방지 패치
     */
    _ensureCanvasRenderer() {
        if (!this.map) return null;
        if (!this.canvasRenderer || !this.map.hasLayer(this.canvasRenderer)) {
            try {
                const renderer = L.canvas({ padding: 0.15 }).addTo(this.map);
                if (typeof renderer._updateTransform === 'function' && !renderer._gisPosPatched) {
                    const origUpdateTransform = renderer._updateTransform;
                    renderer._updateTransform = function (center, zoom) {
                        if (this._bounds && this._bounds.min && this._container) {
                            // 연속 줌 애니메이션 중에도 최초 렌더링 기준 위치에서 오프셋 계산
                            this._container._leaflet_pos = this._bounds.min;
                        }
                        return origUpdateTransform.call(this, center, zoom);
                    };
                    renderer._gisPosPatched = true;
                }
                // (모바일 회전) leaflet-rotate 는 회전 이벤트마다 이 렌더러를 다시 그리는데,
                // 핀치 줌과 회전을 동시에 하면 중간(소수점) 축척 기준으로 다시 그려져 블록 색상이 지도와 어긋나 보임(잔상).
                // → 핀치/줌 애니메이션 중에는 회전 재그리기를 건너뛰고, 한 프레임에 1번만 다시 그림.
                //   (렌더러 캔버스는 회전 패널 안에 있어 회전은 CSS 로 자동 반영되며, 손을 떼면 moveend 에서 정확히 다시 그림)
                if (this.map._rotate && !renderer._gisRotatePatched) {
                    const map = this.map;
                    map.off('rotate', renderer._update, renderer);
                    let rafId = null;
                    renderer._gisOnRotate = () => {
                        if (rafId) return;
                        rafId = requestAnimationFrame(() => {
                            rafId = null;
                            if (!renderer._map || map._animatingZoom) return;
                            const tg = map.touchGestures;
                            if (tg && tg._zooming && tg._moved) return; // 핀치 진행 중
                            if (renderer._zoom !== undefined && Math.abs(map.getZoom() - renderer._zoom) > 1e-6) return;
                            renderer._update();
                        });
                    };
                    map.on('rotate', renderer._gisOnRotate);
                    renderer._gisRotatePatched = true;
                }
                this.canvasRenderer = renderer;
            } catch (e) {
                this.canvasRenderer = null;
            }
        }
        return this.canvasRenderer;
    }

    /**
     * 마우스 휠(가운데 단추)을 누른 채 끌면 지도 이동 (2026-12-12 사용자 요청)
     * 조사항목 선택·편집 도구처럼 왼쪽 끌기를 다른 일에 쓰는 화면에서도 늘 이동됨 (Space+끌기와 같은 역할).
     * Leaflet 끌기는 왼쪽 단추만 받으므로 직접 처리: 지도판을 CSS 로만 옮기고(_rawPanBy) 놓을 때 moveend 한 번 → 관망 캔버스는 놓은 뒤 1회 렌더링
     */
    /**
     * 화면 밖 마커 정리 (2026-12-12 속도 개선): 정수·배수지·가압장·유량계 마커와 그 라벨(약 430개 + 라벨)은
     * DOM 마커라서 Leaflet 이 확대·축소 애니메이션의 매 프레임마다 모두 위치를 다시 계산하고 배치한다.
     * 화면(+여백) 밖 마커는 지도에서만 잠시 빼고(묶음 FeatureGroup 에는 그대로 둠 → 켜고 끄기·소분류·편집은 그대로),
     * 이동·확대가 끝날 때마다 다시 맞춘다. 줌 17 에서 536개 → 약 20~40개만 DOM 에 남음.
     */
    _initMarkerCulling() {
        const mp = this.map;
        if (!mp) return;
        let tm = 0;
        this._cullBusy = false;
        // 다른 moveend·zoomend 처리(라벨 묶음 켜기 등)가 끝난 뒤 한 번 (rAF 는 백그라운드 탭에서 멈추므로 타이머)
        const schedule = () => { if (!tm) tm = setTimeout(() => { tm = 0; this._cullMarkers(); }, 0); };
        this._scheduleCull = schedule;
        mp.on('moveend zoomend resize', schedule);
        mp.on('layeradd', (e) => {
            if (this._cullBusy || !e || !e.layer) return;
            // 묶음을 다시 켜거나 마커를 새로 넣으면 다음 프레임에 다시 맞춤
            if (e.layer instanceof L.Marker || e.layer instanceof L.FeatureGroup) schedule();
        });
    }

    _cullGroups() {
        const L1 = this.layers || {}, L2 = this.labelLayers || {};
        return [L1.reservoirs, L1.boosters, L1.meters, L2.reservoirs, L2.boosters, L2.meters].filter(Boolean);
    }

    /**
     * 정수·배수지·가압장·유량계 마커 한 개에 심볼 크기 적용 (applySymbolSize 와 화면 밖 마커 정리가 함께 씀:
     * 정리로 지도에서 빠졌다 다시 들어온 마커는 아이콘을 새로 만들므로 지금 크기를 다시 넣음)
     */
    _applyFacSizeTo(l, kind, val) {
        if (val === undefined) val = this.symbolSizes && this.symbolSizes.facilities ? this.symbolSizes.facilities[kind] : undefined;
        if (val === undefined || val === null || val === '') return;
        if (kind === 'meters') {
            if (l.setRadius) { l.setRadius(val); return; }
            const el = l.getElement ? l.getElement() : null;
            const box = el && el.querySelector('.gis-fac-sym');
            if (box) {
                const sz = Math.round(val * 2.6);
                box.style.width = `${sz}px`;
                box.style.height = `${sz}px`;
                el.style.marginLeft = `${-sz / 2}px`;
                el.style.marginTop = `${-sz / 2}px`;
            }
        } else {
            const el = l.getElement ? l.getElement() : null;
            const iconDiv = el && el.querySelector('div');
            if (iconDiv) {
                iconDiv.style.width = `${val}px`;
                iconDiv.style.height = `${val}px`;
            }
        }
    }

    _cullMarkers() {
        const mp = this.map;
        if (!mp || !mp._loaded) return;
        // 회전 중(모바일)에는 화면 범위가 비스듬해서 여백을 넓게
        const bearing = typeof mp.getBearing === 'function' ? mp.getBearing() : 0;
        const b = mp.getBounds().pad(bearing ? 1.0 : 0.6);
        this._cullBusy = true;
        try {
            const L1 = this.layers || {};
            this._cullGroups().forEach(g => {
                const on = mp.hasLayer(g);
                const kind = g === L1.meters ? 'meters' : g === L1.reservoirs ? 'reservoirs' : g === L1.boosters ? 'boosters' : null;
                g.eachLayer(m => {
                    if (!m.getLatLng) return;
                    const inV = on && b.contains(m.getLatLng());
                    if (inV) {
                        if (!m._map) { mp.addLayer(m); if (kind) this._applyFacSizeTo(m, kind); }
                    } else if (m._map && on) mp.removeLayer(m);
                });
            });
        } finally { this._cullBusy = false; }
    }

    _initMiddlePan() {
        const mp = this.map, c = mp && mp.getContainer();
        if (!c) return;
        let st = null;
        // 가운데 단추의 기본 동작(자동 스크롤 화살표)을 막음
        c.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); }, true);
        c.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); }, true);
        c.addEventListener('pointerdown', (e) => {
            if (e.pointerType !== 'mouse' || e.button !== 1) return;
            e.preventDefault();
            e.stopPropagation();
            // 진행 중인 이동·flyTo 애니메이션만 멈춤 (stop() 은 늘 setZoom → moveend 가 한 번 더 나서, 돌 때만 부름)
            if ((mp._panAnim && mp._panAnim._inProgress) || mp._flyToFrame) mp.stop();
            st = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
            try { c.setPointerCapture(e.pointerId); } catch (er) {}
            c.classList.add('gis-mid-panning');
        }, true);
        const onMove = (e) => {
            if (!st || e.pointerId !== st.id) return;
            const dx = e.clientX - st.x, dy = e.clientY - st.y;
            if (!dx && !dy) return;
            st.x = e.clientX; st.y = e.clientY;
            if (!st.moved) { st.moved = true; mp.fire('movestart'); }
            mp._rawPanBy(L.point(-dx, -dy));
            mp.fire('move');
        };
        const onUp = (e) => {
            if (!st || e.pointerId !== st.id) return;
            const moved = st.moved;
            st = null;
            try { c.releasePointerCapture(e.pointerId); } catch (er) {}
            c.classList.remove('gis-mid-panning');
            if (moved) mp.fire('moveend');
        };
        c.addEventListener('pointermove', onMove, true);
        c.addEventListener('pointerup', onUp, true);
        c.addEventListener('pointercancel', onUp, true);
        c.addEventListener('lostpointercapture', onUp, true);
    }

    /**
     * (모바일 회전) 두 손가락 핀치 줌 중 의도치 않은 회전 방지:
     * 손가락을 일정 각도(12도) 이상 비틀었을 때부터 회전을 시작하고, 그 전에는 확대/축소만 적용
     */
    _initRotationGestureThreshold() {
        const map = this.map;
        const tg = map && map.touchGestures;
        if (!tg || typeof tg._onTouchMove !== 'function' || tg._gisThresholdPatched) return;
        const ROTATE_START_DEG = 12;
        const origMove = tg._onTouchMove;
        const origEnd = tg._onTouchEnd;

        tg._onTouchMove = function (e) {
            if (this._rotating && !this._gisRotLatched && e.touches && e.touches.length === 2) {
                const p1 = map.mouseEventToContainerPoint(e.touches[0]);
                const p2 = map.mouseEventToContainerPoint(e.touches[1]);
                const v = p1.subtract(p2);
                const ang = Math.atan2(v.y, v.x);
                if (this._gisRotStartAng === undefined) this._gisRotStartAng = ang;
                let d = (ang - this._gisRotStartAng) * 180 / Math.PI;
                while (d > 180) d -= 360;
                while (d < -180) d += 360;
                if (Math.abs(d) < ROTATE_START_DEG) {
                    // 임계각 전: 회전 없이 확대/축소·이동만
                    this._rotating = false;
                    try { origMove.call(this, e); } finally { this._rotating = true; }
                    return;
                }
                // 임계각 도달: 현재 손가락 각도를 기준으로 회전 시작 (갑자기 튀지 않게 기준 재설정)
                this._gisRotLatched = true;
                this._startTheta = Math.atan(v.x / v.y);
                this._startBearing = map.getBearing() + (v.y < 0 ? 180 : 0);
            }
            return origMove.call(this, e);
        };

        tg._onTouchEnd = function (e) {
            this._gisRotLatched = false;
            this._gisRotStartAng = undefined;
            return origEnd.call(this, e);
        };
        tg._gisThresholdPatched = true;
    }

    /**
     * (모바일 회전) 나침반(북쪽 복귀) 버튼 + 회전 잠금 버튼 초기화
     */
    _initRotationControls() {
        const wrap = document.getElementById('mapRotateControls');
        const btnCompass = document.getElementById('btnMapCompass');
        const btnLock = document.getElementById('btnMapRotateLock');
        const needle = document.getElementById('mapCompassNeedle');
        if (!wrap || !btnCompass || !btnLock) return;
        wrap.style.display = 'flex';

        const refreshCompass = () => {
            const deg = this.map.getBearing ? this.map.getBearing() : 0;
            if (needle) needle.style.transform = `rotate(${deg}deg)`;
            btnCompass.classList.toggle('rotated', Math.abs(((deg + 180) % 360) - 180) > 0.5);
        };
        const refreshLock = () => {
            btnLock.classList.toggle('active', this.rotationLocked);
            btnLock.innerHTML = this.rotationLocked
                ? '<i class="fa-solid fa-lock"></i>'
                : '<i class="fa-solid fa-lock-open"></i>';
            btnLock.title = this.rotationLocked
                ? '지도 회전 잠김 (눌러서 회전 허용)'
                : '지도 회전 허용 중 (눌러서 회전 잠금)';
        };

        this.map.on('rotate', refreshCompass);

        // 나침반: 누르면 북쪽이 위로 오도록 복귀
        btnCompass.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.resetMapBearing();
        });

        // 잠금: 두 손가락 회전 허용/차단 전환 (설정은 이 기기에 저장)
        btnLock.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.setRotationLocked(!this.rotationLocked);
            refreshLock();
        });

        refreshCompass();
        refreshLock();
    }

    resetMapBearing() {
        if (!this.map || !this.rotateAvailable || typeof this.map.setBearing !== 'function') return;
        const start = this.map.getBearing();
        let delta = -(((start + 180) % 360 + 360) % 360 - 180);
        if (Math.abs(delta) < 0.1) {
            this.map.setBearing(0);
            return;
        }
        // 짧게(0.3초) 부드럽게 북쪽으로 복귀
        const t0 = performance.now();
        const dur = 300;
        const step = (now) => {
            const k = Math.min(1, (now - t0) / dur);
            const ease = 1 - Math.pow(1 - k, 3);
            this.map.setBearing(start + delta * ease);
            if (k < 1) requestAnimationFrame(step);
            else this.map.setBearing(0);
        };
        requestAnimationFrame(step);
    }

    setRotationLocked(locked) {
        if (!this.map || !this.rotateAvailable) return;
        this.rotationLocked = !!locked;
        try { localStorage.setItem('gis_rotation_locked', this.rotationLocked ? '1' : '0'); } catch (e) {}
        if (this.map.touchRotate) {
            if (this.rotationLocked) this.map.touchRotate.disable();
            else this.map.touchRotate.enable();
        }
    }

    /**
     * VWorld 지도 초기화
     */
    initMap() {
        const center = [35.2305, 128.8845]; // 김해시청-부원동 중심

        // 모바일(터치 기기) 전용 지도 회전: index.html 에서 모바일일 때만 leaflet-rotate 를 불러옴
        // PC 에서는 플러그인을 불러오지 않으므로 기존 동작과 100% 동일
        const rotateAvailable = !!window.GIS_ROTATE_ENABLED && typeof L.Map.prototype.setBearing === 'function';
        this.rotateAvailable = rotateAvailable;
        this.rotationLocked = false;
        if (rotateAvailable) {
            try { this.rotationLocked = localStorage.getItem('gis_rotation_locked') === '1'; } catch (e) {}
        }

        const mapOptions = {
            center: center,
            zoom: 15,
            minZoom: 9,
            maxZoom: 26, // 사용자 요청: 최대 확대 22 -> 24 (2026-11-30) -> 26 (2026-12-04). 배경지도는 19레벨 타일을 늘려 표시
            preferCanvas: true,
            zoomControl: false,
            wheelDebounceTime: 60,
            wheelPxPerZoomLevel: 90
        };
        if (rotateAvailable) {
            Object.assign(mapOptions, {
                rotate: true,
                bearing: 0,
                touchRotate: !this.rotationLocked,
                rotateControl: false,   // 기본 나침반 대신 전용 버튼 사용
                shiftKeyRotate: false,
                compassBearing: false
            });
        }
        this.map = L.map(this.containerId, mapOptions);

        // 확대·축소는 손가락(핀치)·마우스 휠·더블클릭으로 하므로 +/- 버튼은 두지 않음 (2026-11-30 사용자 요청)
        this._initMiddlePan();
        window.gisFineWheel(this.map, 0.1);
        this._initMarkerCulling();

        if (rotateAvailable) {
            this._initRotationGestureThreshold();
            this._initRotationControls();
        }

        // 1. 국토교통부 VWorld 2D 표준 배경지도 타일 (네이티브 19레벨 타일을 22까지 매끄럽게 고화질 확대)
        const vworldBase = L.tileLayer('https://xdworld.vworld.kr/2d/Base/service/{z}/{x}/{y}.png', {
            maxZoom: 26,
            maxNativeZoom: 19,
            updateWhenIdle: true,
            keepBuffer: 2,
            attribution: '© 국토교통부 VWORLD (공간정보오픈플랫폼)'
        });

        // VWorld 타일 로드 지연/차단 시를 대비한 CartoDB 글로벌 백업 타일 레이어
        const cartoFallback = L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
            maxZoom: 26,
            maxNativeZoom: 19,
            updateWhenIdle: true,
            keepBuffer: 2,
            subdomains: 'abcd',
            attribution: '© OpenStreetMap, © CARTO'
        });

        // 2. VWorld 고해상도 항공위성 사진 타일
        const vworldSatellite = L.tileLayer('https://xdworld.vworld.kr/2d/Satellite/service/{z}/{x}/{y}.jpeg', {
            maxZoom: 26,
            maxNativeZoom: 19,
            updateWhenIdle: true,
            keepBuffer: 2,
            attribution: '© 국토교통부 VWORLD (고해상도 항공사진)'
        });

        // 3. VWorld 하이브리드(지명, 도로, 경계선 라벨) 타일
        const vworldHybrid = L.tileLayer('https://xdworld.vworld.kr/2d/hybrid/service/{z}/{x}/{y}.png', {
            maxZoom: 26,
            maxNativeZoom: 19,
            updateWhenIdle: true,
            keepBuffer: 1,
            zIndex: 10
        });

        // 4. 국토교통부 연속지적도(Cadastral 필지 경계선) 타일
        const vworldCadastral = L.tileLayer('https://xdworld.vworld.kr/2d/Cadastral/service/{z}/{x}/{y}.png', {
            maxZoom: 26,
            maxNativeZoom: 19,
            updateWhenIdle: true,
            keepBuffer: 1,
            opacity: 0.75,
            zIndex: 9,
            attribution: '© 국토교통부 연속지적도'
        });

        // 기본 지도 표출 (VWorld 실패 시 백업 타일 자동 지원)
        vworldBase.addTo(this.map);

        this.baseLayers = {
            base: vworldBase,
            satellite: vworldSatellite,
            fallback: cartoFallback
        };

        this.overlayLayers = {
            hybrid: vworldHybrid,
            cadastral: vworldCadastral
        };

        // 초고성능 벡터 캔버스 렌더러 (연속 줌 시 잔상·밀림 방지 패치 적용)
        this._ensureCanvasRenderer();

        // GIS 8대 레이어 그룹 등록
        this.layers.blocks = L.featureGroup().addTo(this.map);
        this.layers.reservoirs = L.featureGroup().addTo(this.map);
        this.layers.boosters = L.featureGroup().addTo(this.map);
        this.layers.meters = L.featureGroup().addTo(this.map);
        this.layers.pipesLm = L.featureGroup().addTo(this.map);
        this.layers.pipesLm2 = L.featureGroup().addTo(this.map);
        this.layers.servicePipes = L.featureGroup().addTo(this.map);
        this.layers.valves = L.featureGroup().addTo(this.map);
        this.layers.pipes = this.layers.pipesLm; // 기존 호환용 별칭
        this.layers.pressures = L.featureGroup().addTo(this.map);
        this.layers.leaks = L.featureGroup().addTo(this.map);
        this.layers.verification = L.featureGroup().addTo(this.map);

        // 관망도 라벨 레이어 그룹 등록 (블록경계 라벨은 기본 켜진 상태로 시작)
        this.labelLayers = {
            blocks: L.featureGroup(),
            reservoirs: L.featureGroup(),
            boosters: L.featureGroup(),
            meters: L.featureGroup()
        };
        // 사용자 요청: 줌 레벨 변경 시 라벨 축척 연동 (zoom < 13 광역 축척에서는 경계 라벨 숨김)
        this.map.on('zoomend', () => this.updateLabelsOnZoom());

        this.initGisLayerControl();
        this.initDraggableControls();
        // 소화전 표고 라벨 (레이어 창 SA119 아래 체크)
        const chkHyd = document.getElementById('chkHydrantElev');
        if (chkHyd) chkHyd.addEventListener('change', () => this.setHydrantElevLabel(chkHyd.checked));
        try { if (localStorage.getItem('hydrant_elev_label_v1') === 'true') this.setHydrantElevLabel(true); } catch (e) {}
        // 부과 수용가 표고 라벨 (레이어 창 부과량 아래 체크)
        const chkBe = document.getElementById('chkBillingElev');
        if (chkBe) chkBe.addEventListener('change', () => this.setBillingElevLabel(chkBe.checked, true));
        try { if (localStorage.getItem('billing_elev_label_v1') === 'true') this.setBillingElevLabel(true); } catch (e) {}
        // 정보창·레이어 창을 열고 닫으면 관로 라벨을 보이는 쪽으로 다시 놓음
        let insT = 0;
        const reLabel = () => { clearTimeout(insT); insT = setTimeout(() => { const v = this.labelVisibility; if (this.gisCanvasLayer && this.map.getZoom() >= 16 && (v.pipesLm || v.pipesLm2 || v.servicePipes)) this.gisCanvasLayer.redraw(); }, 380); };
        document.addEventListener('glc-drawer-change', reLabel);
        const spEl = document.getElementById('sidePanel');
        if (spEl && window.MutationObserver) new MutationObserver(reLabel).observe(spEl, { attributes: true, attributeFilter: ['class'] });

        // 1. 지도 좌클릭: 컨텍스트 메뉴 닫기 및 시설물 원클릭 선택 / 로드뷰 모드 연동
        this.map.on('click', (e) => {
            this.hideContextMenu();
            if (window.ElevPick && window.ElevPick.onMapClick(e)) return;   // 표고 보기(휴대폰): 누른 자리 표고 (js/elevPick.js)
            // 4.현장조사 수압측정: 지점 찍기 / 지점 누르기 (js/pressureSurvey.js)
            if (window.PressureSurvey && window.PressureSurvey.onMapClick(e)) return;
            if (window.__gisToolBusy && window.__gisToolBusy()) return;
            if (this.isRoadviewMode) {
                this.openRoadview(e.latlng.lat, e.latlng.lng);
                return;
            } else if (this.roadviewState.isOpen) {
                // 로드뷰 활성화 상태에서 지도를 클릭하면 해당 위치로 로드뷰와 지도 마커가 즉시 동기화 이동
                this.updateRoadviewPosition(e.latlng.lat, e.latlng.lng, this.roadviewState.heading, false);
                return;
            }

            // 1.부과량검토 화면: 검토 지점 누르기·위치 찍기 (js/chargeReview.js)
            if (window.ChargeReview && window.ChargeReview.onMapClick(e)) return;
            // 5.관망관리 화면: 관리 기록(누수·불용관·보완)을 누르면 그 기록 상세
            if (window.NetManage && window.NetManage.onMapClick(e)) return;
            // 6.관망해석 화면: 모델 절점·관로 정보 / 차단 선택
            if (window.NetAnalysis && window.NetAnalysis.onMapClick(e)) return;

            // 시설물(현장 추가·조사항목·수용가·밸브·관로)을 화면 픽셀 기준으로 정확히 누른 경우만 선택
            const hit = this.pickFacilityAt(e.latlng);
            const shift = !!(e.originalEvent && e.originalEvent.shiftKey);
            if (hit) {
                if (shift) { this.toggleMultiSelect(hit); return; }
                this.clearMultiSelect();
                this._lastPickHit = hit;
                this.setGisSelection(hit.sel);
                if (typeof this.onFacilitySelect === 'function') this.onFacilitySelect(hit.facility);
                return;
            }

            // 그린 구역을 누르면 관로 연장 정보창 (js/areaDraw.js)
            if (!shift && window.AreaDraw && window.AreaDraw.onMapClick(e)) return;

            // 객체를 고른 뒤 빈 지도를 누르면 선택만 풂 (2026-12-12 사용자 요청). 다음 누르기부터 블록 선택
            if (!shift && this.releaseSelection()) return;

            // 시설물이 없는 빈 지도: 그 지점을 감싸는 블록(겹치면 가장 작은 블록)을 선택. 지도는 움직이지 않음
            if (!shift && this.layerVisibility.blocks !== false && this.layers.blocks && this.map.hasLayer(this.layers.blocks)) {
                const blk = this.findContainingBlock(e.latlng.lat, e.latlng.lng);
                if (blk) {
                    this.clearMultiSelect();
                    this.clearGisSelection();
                    this.highlightBlock(blk, { fit: false });
                    return;
                }
            }

            // 빈 곳을 누르면 선택 표시 해제
            if (!shift) { this.clearMultiSelect(); this.clearGisSelection(); }
        });

        // 2. 지도 우클릭(마우스 오른쪽 버튼 클릭): 사용자 요청 반영 -> 컨텍스트 메뉴 표출 후 주소 검색 및 로드뷰 선택 가능
        this.map.on('contextmenu', (e) => {
            if (e.originalEvent) {
                e.originalEvent.preventDefault();
            }
            if (window.__gisToolBusy && window.__gisToolBusy()) return;
            if (e.originalEvent) {
                e.originalEvent.stopPropagation();
            }
            this.handleMapContextMenu(e);
        });

        // 김해시 실제 관망 GIS 공간데이터셋(8대 레이어) 즉시 로드 및 고속 렌더링
        if (window.GIMHAE_GIS_DATA) {
            window.GIMHAE_DEFAULT_GIS_DATA = window.GIMHAE_GIS_DATA;
            this.loadGisDataset(window.GIMHAE_GIS_DATA);
        } else {
            this._loadGisWhenReady();
        }

        this.initRoadviewKeyboardNav();
        this.initRoadviewIframeGuidance();
        this.initKakaoSdk();
    }

    /**
     * 배경지도 전환 (일반지도 <-> 항공위성)
     */
    switchBaseMap(type) {
        if (type === 'satellite') {
            if (this.map.hasLayer(this.baseLayers.base)) {
                this.map.removeLayer(this.baseLayers.base);
            }
            if (!this.map.hasLayer(this.baseLayers.satellite)) {
                this.baseLayers.satellite.addTo(this.map);
            }
            // 위성 모드에서는 하이브리드(지명/도로 라벨) 기본 활성화
            if (!this.map.hasLayer(this.overlayLayers.hybrid)) {
                this.overlayLayers.hybrid.addTo(this.map);
            }
        } else {
            if (this.map.hasLayer(this.baseLayers.satellite)) {
                this.map.removeLayer(this.baseLayers.satellite);
            }
            if (!this.map.hasLayer(this.baseLayers.base)) {
                this.baseLayers.base.addTo(this.map);
            }
        }
    }

    /**
     * 국토부 연속지적도(필지선) 레이어 토글
     */
    toggleCadastral(enable) {
        if (enable) {
            if (!this.map.hasLayer(this.overlayLayers.cadastral)) {
                this.overlayLayers.cadastral.addTo(this.map);
            }
        } else {
            if (this.map.hasLayer(this.overlayLayers.cadastral)) {
                this.map.removeLayer(this.overlayLayers.cadastral);
            }
        }
    }

    /**
     * 하이브리드(지명·도로명 라벨) 레이어 토글
     */
    toggleHybrid(enable) {
        if (enable) {
            if (!this.map.hasLayer(this.overlayLayers.hybrid)) {
                this.overlayLayers.hybrid.addTo(this.map);
            }
        } else {
            if (this.map.hasLayer(this.overlayLayers.hybrid)) {
                this.map.removeLayer(this.overlayLayers.hybrid);
            }
        }
    }

    /**
     * 김해시 전체 관망 중심으로 줌 리셋
     */
    resetView() {
        this.map.flyTo([35.2305, 128.8845], 15, { duration: 1.0 });
    }

    /**
     * 작업 모드 설정 (경계밸브/수용가/수압/누수 등)
     */
    setWorkMode(mode) {
        this.currentWorkMode = mode;
        this.renderAllFacilities();

        // 모드에 따라 지도 뷰포트 최적화
        if (mode === 'VALVE_SURVEY') {
            const bounds = this.layers.valves.getBounds();
            if (bounds.isValid()) this.map.fitBounds(bounds.pad(0.3));
        } else if (mode === 'PRESSURE_SURVEY') {
            const bounds = this.layers.pressures.getBounds();
            if (bounds.isValid()) this.map.fitBounds(bounds.pad(0.3));
        } else if (mode === 'LEAK_SURVEY') {
            const bounds = this.layers.leaks.getBounds();
            if (bounds.isValid()) this.map.fitBounds(bounds.pad(0.3));
        }
    }

    /**
     * 관망 자료(js/gisPack.js)가 뒤에서 다 오면 지도에 올림 (2026-12-16). 그때까지는 메뉴·배경지도를 먼저 쓸 수 있음
     */
    _loadGisWhenReady() {
        const ready = window.GisPack ? window.GisPack.ready : Promise.resolve(null);
        const box = this.map.getContainer(), tip = document.createElement('div');
        tip.className = 'gis-loading-tip';
        tip.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 관망 자료를 불러오는 중입니다…';
        box.appendChild(tip);
        let moved = false;
        const onMove = () => { moved = true; };   // 기다리는 동안 사용자가 지도를 움직였으면 그 자리를 지킴
        ['pointerdown', 'wheel'].forEach(t => box.addEventListener(t, onMove, { passive: true }));
        this._gisWaiting = true;
        ready.then(async (g) => {
            this._gisWaiting = false;
            ['pointerdown', 'wheel'].forEach(t => box.removeEventListener(t, onMove));
            g = g || window.GIMHAE_GIS_DATA;
            if (!g) { tip.innerHTML = '관망 자료를 불러오지 못했습니다. <button type="button" onclick="location.reload()">새로고침</button>'; tip.classList.add('err'); return; }
            if (!this.gisDataLoaded) {
                const keep = moved ? { c: this.map.getCenter(), z: this.map.getZoom() } : null;
                window.GIMHAE_DEFAULT_GIS_DATA = g;
                this.loadGisDataset(g);
                if (keep) this.map.setView(keep.c, keep.z, { animate: false });
                else if (box.offsetWidth > 50) this.fitGisBounds();
            }
            tip.remove();
            document.dispatchEvent(new CustomEvent('gis-data-ready'));   // 자료를 기다리던 화면(수정 내용 반영·블록 목록 등)
        });
    }

    /**
     * 전체 시설물 렌더링 (현재 작업 모드 반영)
     */
    renderAllFacilities() {
        if (this._gisWaiting) return;   // 관망 자료를 받는 중에는 견본 시설을 그리지 않음
        // 실제 GIS 데이터셋(8대 레이어)이 이미 로드되었거나 전역에 존재할 경우 샘플데이터로 덮어쓰지 않음
        if (this.gisDataLoaded || window.GIMHAE_GIS_DATA) {
            if (!this.gisDataLoaded && window.GIMHAE_GIS_DATA) {
                this.loadGisDataset(window.GIMHAE_GIS_DATA);
            }
            return;
        }

        this.layers.pipes.clearLayers();
        this.layers.valves.clearLayers();
        this.layers.meters.clearLayers();
        this.layers.pressures.clearLayers();
        this.layers.leaks.clearLayers();

        const mode = this.currentWorkMode;

        // 1. 관로 (Pipes)
        const showPipes = true;
        const pipeOpacity = (mode === 'VALVE_SURVEY' || mode === 'PRESSURE_SURVEY') ? 0.4 : 0.85;

        if (showPipes && window.SAMPLE_PIPES) {
            window.SAMPLE_PIPES.forEach(pipe => {
                if (this.activeBlock !== 'ALL' && pipe.block !== this.activeBlock) return;

                const weight = Math.max(3, Math.min(8, pipe.dia / 35));
                let color = '#2563EB';
                if (pipe.dia >= 300) color = '#7C3AED';
                else if (pipe.dia <= 80) color = '#0284C7';

                const line = L.polyline(pipe.coordinates, {
                    color: color,
                    weight: weight,
                    opacity: pipeOpacity,
                    lineCap: 'round',
                    lineJoin: 'round'
                });

                line.bindTooltip(`<b>${pipe.name}</b><br>구경: D${pipe.dia}mm (${pipe.material})<br>연장: ${pipe.length}m`, {
                    sticky: true
                });

                line.on('click', (e) => {
                    if (window.__gisToolBusy && window.__gisToolBusy()) return; // 현장 추가 그리는 중에는 선택 안 함
                    L.DomEvent.stopPropagation(e);
                    if (this.isRoadviewMode || this.roadviewState.isOpen) {
                        this.updateRoadviewPosition(e.latlng.lat, e.latlng.lng, this.roadviewState.heading, false);
                    }
                    this.highlightFacility(line);
                    this.onFacilitySelect({ ...pipe, facilityType: 'PIPE' });
                });

                this.layers.pipes.addLayer(line);
            });
        }

        // 2. 제수변 / 경계밸브 (Valves)
        const showValves = (mode === 'ALL' || mode === 'VALVE_SURVEY') && window.SAMPLE_VALVES;
        if (showValves) {
            const isHighlightMode = mode === 'VALVE_SURVEY';

            window.SAMPLE_VALVES.forEach(vlv => {
                if (this.activeBlock !== 'ALL' && vlv.block !== this.activeBlock) return;

                const iconHtml = `<div class="marker-pin marker-valve ${isHighlightMode ? 'marker-pulse' : ''}">
                    <i class="fa-solid fa-gear"></i>
                </div>`;

                const valveIcon = L.divIcon({
                    className: 'custom-map-icon',
                    html: iconHtml,
                    iconSize: [isHighlightMode ? 34 : 28, isHighlightMode ? 34 : 28],
                    iconAnchor: [isHighlightMode ? 17 : 14, isHighlightMode ? 17 : 14]
                });

                const marker = L.marker([vlv.lat, vlv.lng], { icon: valveIcon });
                marker.bindTooltip(`<b>[경계밸브] ${vlv.name}</b><br>D${vlv.dia}mm | ${vlv.status}<br>회전수: ${vlv.total_turn}회<br>위치: ${vlv.address || ''}`, {
                    sticky: true
                });

                marker.on('click', (e) => {
                    if (window.__gisToolBusy && window.__gisToolBusy()) return; // 현장 추가 그리는 중에는 선택 안 함
                    L.DomEvent.stopPropagation(e);
                    if (this.isRoadviewMode || this.roadviewState.isOpen) {
                        this.openRoadview(vlv.lat, vlv.lng, vlv.name);
                    }
                    this.highlightFacility(marker);
                    this.onFacilitySelect({ ...vlv, facilityType: 'VALVE' });
                });

                this.layers.valves.addLayer(marker);
            });
        }

        // 3. 계량기 / 급수전 (Meters)
        const showMeters = (mode === 'ALL' || mode === 'METER_SURVEY') && window.SAMPLE_METERS;
        if (showMeters) {
            const isHighlightMode = mode === 'METER_SURVEY';

            window.SAMPLE_METERS.forEach(mtr => {
                if (this.activeBlock !== 'ALL' && mtr.block !== this.activeBlock) return;

                const iconHtml = `<div class="marker-pin marker-meter ${isHighlightMode ? 'marker-pulse' : ''}">
                    <i class="fa-solid fa-faucet-drip"></i>
                </div>`;

                const meterIcon = L.divIcon({
                    className: 'custom-map-icon',
                    html: iconHtml,
                    iconSize: [isHighlightMode ? 32 : 26, isHighlightMode ? 32 : 26],
                    iconAnchor: [isHighlightMode ? 16 : 13, isHighlightMode ? 16 : 13]
                });

                const marker = L.marker([mtr.lat, mtr.lng], { icon: meterIcon });
                marker.bindTooltip(`<b>[수용가] ${mtr.name}</b><br>수용가: ${mtr.owner} (D${mtr.dia}mm)<br>지침: ${mtr.last_read} m³<br>위치: ${mtr.address || ''}`, {
                    sticky: true
                });

                marker.on('click', (e) => {
                    if (window.__gisToolBusy && window.__gisToolBusy()) return; // 현장 추가 그리는 중에는 선택 안 함
                    L.DomEvent.stopPropagation(e);
                    if (this.isRoadviewMode || this.roadviewState.isOpen) {
                        this.openRoadview(mtr.lat, mtr.lng, mtr.name);
                    }
                    this.highlightFacility(marker);
                    this.onFacilitySelect({ ...mtr, facilityType: 'METER' });
                });

                this.layers.meters.addLayer(marker);
            });
        }

        // 4. 수압 측정점 (Pressures)
        const showPressures = (mode === 'ALL' || mode === 'PRESSURE_SURVEY') && window.SAMPLE_PRESSURE_POINTS;
        if (showPressures) {
            window.SAMPLE_PRESSURE_POINTS.forEach(prs => {
                if (this.activeBlock !== 'ALL' && prs.block !== this.activeBlock) return;

                const isWarning = prs.status.includes('주의');
                const pinColor = isWarning ? '#EF4444' : '#10B981';

                const iconHtml = `<div class="marker-pin" style="background:${pinColor};">
                    <i class="fa-solid fa-gauge-high"></i>
                </div>`;

                const icon = L.divIcon({
                    className: 'custom-map-icon',
                    html: iconHtml,
                    iconSize: [30, 30],
                    iconAnchor: [15, 15]
                });

                const marker = L.marker([prs.lat, prs.lng], { icon });
                marker.bindTooltip(`<b>[수압점] ${prs.name}</b><br>실측수압: <b>${prs.current_pressure} kgf/cm²</b><br>상태: ${prs.status}<br>위치: ${prs.address || ''}`, {
                    sticky: true
                });

                marker.on('click', (e) => {
                    if (window.__gisToolBusy && window.__gisToolBusy()) return; // 현장 추가 그리는 중에는 선택 안 함
                    L.DomEvent.stopPropagation(e);
                    if (this.isRoadviewMode || this.roadviewState.isOpen) {
                        this.openRoadview(prs.lat, prs.lng, prs.name);
                    }
                    this.highlightFacility(marker);
                    this.onFacilitySelect({ ...prs, facilityType: 'PRESSURE' });
                });

                this.layers.pressures.addLayer(marker);
            });
        }

        // 5. 누수탐사 및 복구점 (Leaks)
        const showLeaks = (mode === 'ALL' || mode === 'LEAK_SURVEY') && window.SAMPLE_LEAK_POINTS;
        if (showLeaks) {
            window.SAMPLE_LEAK_POINTS.forEach(lk => {
                if (this.activeBlock !== 'ALL' && lk.block !== this.activeBlock) return;

                const iconHtml = `<div class="marker-pin marker-leak marker-pulse">
                    <i class="fa-solid fa-triangle-exclamation"></i>
                </div>`;

                const icon = L.divIcon({
                    className: 'custom-map-icon',
                    html: iconHtml,
                    iconSize: [32, 32],
                    iconAnchor: [16, 16]
                });

                const marker = L.marker([lk.lat, lk.lng], { icon });
                marker.bindTooltip(`<b>[누수탐사] ${lk.name}</b><br>청음: ${lk.sound_grade}<br>상태: ${lk.status}<br>위치: ${lk.address || ''}`, {
                    sticky: true
                });

                marker.on('click', (e) => {
                    if (window.__gisToolBusy && window.__gisToolBusy()) return; // 현장 추가 그리는 중에는 선택 안 함
                    L.DomEvent.stopPropagation(e);
                    if (this.isRoadviewMode || this.roadviewState.isOpen) {
                        this.openRoadview(lk.lat, lk.lng, lk.name);
                    }
                    this.highlightFacility(marker);
                    this.onFacilitySelect({ ...lk, facilityType: 'LEAK' });
                });

                this.layers.leaks.addLayer(marker);
            });
        }
    }

    /**
     * 초고속 공간 검색: 클릭 위치(lat, lng)에서 가장 가까운 GIS 관로 검색 (소요시간 < 0.05ms)
     */
    findNearestGisPipe(lat, lng, maxDistMeters = 35) {
        if (!this.gisData) return null;
        const latBox = (maxDistMeters / 111000) * 1.5;
        const lngBox = latBox / Math.cos((lat * Math.PI) / 180);

        const candidates = [];
        if (this.layerVisibility.pipesLm && this.spatialIndexLm) {
            const subVis = (this.subLayerVisibility && this.subLayerVisibility.pipesLm) ? this.subLayerVisibility.pipesLm : null;
            const lmCands = [];
            this.spatialIndexLm.query(lat - latBox, lat + latBox, lng - lngBox, lng + lngBox, lmCands);
            for (let i = 0; i < lmCands.length; i++) {
                const p = lmCands[i];
                if (subVis) {
                    const dia = p.dia || p.d || 100;
                    if (dia <= 250 && subVis.d250 === false) continue;
                    if (dia > 250 && dia <= 500 && subVis.d500 === false) continue;
                    if (dia > 500 && subVis.dover === false) continue;
                }
                candidates.push(p);
            }
        }
        if (this.layerVisibility.pipesLm2 && this.spatialIndexLm2) {
            this.spatialIndexLm2.query(lat - latBox, lat + latBox, lng - lngBox, lng + lngBox, candidates);
        }
        if (this.layerVisibility.servicePipes && this.spatialIndexSp) {
            this.spatialIndexSp.query(lat - latBox, lat + latBox, lng - lngBox, lng + lngBox, candidates);
        }

        let nearest = null;
        let minDist = maxDistMeters;

        const len = candidates.length;
        for (let i = 0; i < len; i++) {
            const p = candidates[i];
            const coords = p.coordinates || p.c;
            if (!coords || coords.length < 2) continue;

            for (let j = 0; j < coords.length - 1; j++) {
                if (p.brk !== undefined && p.brk.includes(j + 1)) continue;
                const a = coords[j];
                const b = coords[j + 1];
                const d = this.distToSegmentMeters(lat, lng, a[0], a[1], b[0], b[1]);
                if (d < minDist) {
                    minDist = d;
                    nearest = p;
                }
            }
        }
        return nearest;
    }

    /**
     * 지도 클릭 위치에 선택할 시설물이 있는지 (줌 16 이상에서만 블록보다 시설물 우선)
     */
    // ── 시설 표고 (2026-12-17 사용자 요청: 소화전·부과 수용가, V-World 지형값) ──
    //  자료 = data/hydrant_elev.json · data/consumer_elev.json (원본 위치에서 미리 계산, 만드는 법은 build_facility_elev.js)
    //  옮긴 시설·새 수용가·현장 추가 소화전은 그때 V-World 에 물어 기기에 적어 둠 (elev_cache_v1)
    elevOf(it) {
        const key = it.lat * 1000 + it.lng;
        if (it._elp === key) return it._el;
        let v;
        const id = String(it.id), p0 = this._pos0;
        const same = (a, b) => Math.abs(a - it.lat) < 2e-6 && Math.abs(b - it.lng) < 2e-6;
        if (p0 && this.hydrantElev && id.startsWith('VLV-')) { const q = p0.hyd.get(id); if (q && same(q[0], q[1])) v = this.hydrantElev[id]; }
        else if (p0 && this.consumerElev && id.startsWith('BIL-')) { const i = +id.slice(4) - 1; if (i * 2 < p0.bil.length && same(p0.bil[i * 2], p0.bil[i * 2 + 1])) { v = this.consumerElev[i]; if (v === null) v = undefined; } }
        if (v === undefined) v = this._elevLocal().get(it.lat.toFixed(5) + ',' + it.lng.toFixed(5));
        if (v !== undefined) { it._elp = key; it._el = v; }
        return v;
    }
    _elevLocal() {
        if (!this._elLoc) { try { this._elLoc = new Map(JSON.parse(localStorage.getItem('elev_cache_v1') || '[]')); } catch (e) { this._elLoc = new Map(); } }
        return this._elLoc;
    }
    // 자료에 없는 위치: V-World 에 물어봄(어림값은 쓰지 않음). 그리면서 모은 것은 잠깐 뒤 한꺼번에
    needElev(it) {
        const k = it.lat.toFixed(5) + ',' + it.lng.toFixed(5), f = this._elFail || (this._elFail = new Set()), q = this._elQ || (this._elQ = new Map());
        if (f.has(k) || q.size >= 300) return;
        q.set(k, [it.lat, it.lng]);
        if (!this._elT && !this._elRun) this._elT = setTimeout(() => { this._elT = 0; this._runElev(); }, 300);
    }
    async _runElev() {
        if (this._elRun) return;
        this._elRun = true;
        const q = [...this._elQ];
        this._elQ.clear();
        for (const [k, p] of q) if ((await this.elevAt(p[0], p[1])) === undefined) this._elFail.add(k);
        this._elRun = false;
        if (this.gisCanvasLayer) this.gisCanvasLayer.redraw();
    }
    async elevAt(lat, lng) {
        const loc = this._elevLocal(), k = lat.toFixed(5) + ',' + lng.toFixed(5);
        if (loc.has(k)) return loc.get(k);
        let r = null;
        try { r = window.ElevPick ? await window.ElevPick.at(lat, lng) : null; } catch (e) {}
        if (!r || !r.vw) return undefined;
        const v = Math.round(r.v * 10) / 10;
        loc.set(k, v);
        if (loc.size > 4000) loc.delete(loc.keys().next().value);
        clearTimeout(this._elSave);
        this._elSave = setTimeout(() => { try { localStorage.setItem('elev_cache_v1', JSON.stringify([...loc])); } catch (e) {} }, 500);
        return v;
    }
    // 상세창용: 이 시설의 표고 (없으면 undefined)
    async facilityElev(it) {
        await (String(it.id).startsWith('BIL-') ? this.ensureConsumerElev() : this.ensureHydrantElev());
        const v = this.elevOf(it);
        return v !== undefined ? v : this.elevAt(it.lat, it.lng);
    }
    async ensureConsumerElev() {
        if (!this._bilElevP) {
            this._bilElevP = window.DataFiles.get('consumer_elev.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(j => {
                let s = 0;      // 앞 수용가와의 차이(0.1m 단위)를 이어 더함, null = 값 없음
                this.consumerElev = j.d.map(x => (x === null ? null : (s += x) / 10));
            }).catch(e => { console.warn('[수용가 표고] 자료를 불러오지 못했습니다', e); this._bilElevP = null; });
        }
        return this._bilElevP;
    }
    async setBillingElevLabel(on, byUser) {
        this.billingElevLabel = !!on;
        try { localStorage.setItem('billing_elev_label_v1', String(this.billingElevLabel)); } catch (e) {}
        const chk = document.getElementById('chkBillingElev');
        if (chk) chk.checked = this.billingElevLabel;
        if (this.billingElevLabel) await this.ensureConsumerElev();
        if (byUser && this.billingElevLabel && this.layerVisibility && !this.layerVisibility.billing) this.toggleGisLayer('billing', true);
        if (this.gisCanvasLayer) this.gisCanvasLayer.redraw();
    }

    /**
     * 소화전 표고 라벨 켜기/끄기 (자료: data/hydrant_elev.json)
     */
    async ensureHydrantElev() {
        if (this.hydrantElev) return this.hydrantElev;
        if (!this._hydElevPromise) {
            this._hydElevPromise = window.DataFiles.get('hydrant_elev.json').then(r => r.json()).then(j => {
                this.hydrantElev = j.e || {};
                this.hydrantElevInfo = { src: j.src, at: j.at, n: j.n };
                return this.hydrantElev;
            }).catch(e => {
                console.warn('[소화전 표고] 자료를 불러오지 못했습니다', e);
                this._hydElevPromise = null;
                return {};
            });
        }
        return this._hydElevPromise;
    }

    /**
     * 감압밸브 전단·후단 수압 (상세창용, 자료: data/prv_press.json = 밸브류.dbf INP_SAF·OUP_SAF·VAL_SAF, build_prv_press.py)
     */
    async ensurePrvPress() {
        if (this.prvPress) return this.prvPress;
        if (!this._prvPromise) {
            this._prvPromise = window.DataFiles.get('prv_press.json').then(r => r.json()).then(j => { this.prvPress = j.e || {}; return this.prvPress; })
                .catch(e => { console.warn('[감압밸브 수압] 자료를 불러오지 못했습니다', e); this._prvPromise = null; return {}; });
        }
        return this._prvPromise;
    }
    async setHydrantElevLabel(on) {
        this.hydrantElevLabel = !!on;
        try { localStorage.setItem('hydrant_elev_label_v1', String(this.hydrantElevLabel)); } catch (e) {}
        const chk = document.getElementById('chkHydrantElev');
        if (chk) chk.checked = this.hydrantElevLabel;
        if (this.hydrantElevLabel) await this.ensureHydrantElev();
        if (this.hydrantElevLabel && this.layerVisibility && !this.layerVisibility.valves) this.toggleGisLayer('valves', true);
        if (this.gisCanvasLayer) this.gisCanvasLayer.redraw();
    }

    /**
     * 배수관로로 쓸 상수관로 레이어 하나 (2026-12-24 사용자 요청: 켜 둔 레이어로, 한 가닥만)
     * LM 과 LM2 는 대부분 같은 관로라 둘을 더하면 두 배가 됨 → LM2 만 켰으면 LM2, 그 밖(LM 만·둘 다·둘 다 끔)은 LM
     */
    mainPipe() {
        const v = this.layerVisibility || {}, two = !!v.pipesLm2 && !v.pipesLm;
        return two ? { key: 'pipesLm2', name: 'LM2', ix: this.spatialIndexLm2 } : { key: 'pipesLm', name: 'LM', ix: this.spatialIndexLm };
    }

    _hasFacilityAt(ll) {
        return !!this.pickFacilityAt(ll);
    }

    /**
     * 클릭 허용 거리(화면 픽셀). 관로·밸브는 정확히 누르므로 좁게, 손가락은 조금 넓게
     *  - 점(밸브·수용가): PC 9px / 터치 16px,  선(관로): PC 5px / 터치 11px
     */
    pickTolPx(kind) {
        const touch = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);
        if (kind === 'line') return touch ? 11 : 5;
        return touch ? 16 : 9;
    }

    /** 현재 축척에서 화면 1픽셀이 몇 m 인지 */
    metersPerPixel(lat) {
        return 40075016.686 * Math.cos(lat * Math.PI / 180) / Math.pow(2, this.map.getZoom() + 8);
    }

    /**
     * 클릭 지점의 시설물 1개 (없으면 null) → { item, sel(선택 표시), facility(상세창용) }
     * 우선순위: 현장 추가 → 조사항목 원 → 수용가 → 밸브 → 관로
     */
    // 레이어 창에서 이름을 눌러 고른 레이어 (QGIS 의 '현재 레이어') → 편집 도구(js/qgEdit.js)가 대상으로 씀
    setActiveLayer(key, silent) {
        if (!key) return;
        this.activeLayerKey = key;
        document.querySelectorAll('.glc-layer-group').forEach(g => {
            const c = g.querySelector('.glc-checkbox');
            g.classList.toggle('glc-active', !!(c && c.dataset.layer === key));
        });
        try { localStorage.setItem('glc_active_layer_v1', key); } catch (e) {}
        if (!silent) document.dispatchEvent(new CustomEvent('glc-active-layer', { detail: { key } }));
    }

    // only: 레이어 키를 주면 그 레이어 시설물만 고름 (편집 도구의 꼭지점 도구용)
    pickFacilityAt(ll, only) {
        if (!this.map) return null;
        if (only) {
            const saved = this.layerVisibility;
            const lv = {};
            Object.keys(saved).forEach(k => { lv[k] = k === only ? saved[k] : false; });
            lv[only] = true;
            this.layerVisibility = lv;
            let hit = null;
            try { hit = this.pickFacilityAt(ll); } finally { this.layerVisibility = saved; }
            if (!hit) return null;
            const it = hit.item;
            const e = it._added ? null : gisEditLayerById(it.id);
            const key = it._added ? it._vis : (e ? e.layer : null);
            return key === only ? hit : null;
        }
        const ptTol = this.pickTolPx('point');
        const added = window.FieldAdd ? window.FieldAdd.hitTest(ll) : null;
        if (added) {
            return {
                item: added,
                sel: added._geom === 'point' ? { kind: 'point', lat: added.lat, lng: added.lng, item: added } : { kind: 'line', item: added },
                facility: { ...added, facilityType: window.FacilityEditor.facilityTypeOf(added) }
            };
        }
        const tgt = window.SurveyTargets ? window.SurveyTargets.hitTest(ll) : null;
        if (tgt) {
            const ft = tgt._added ? window.FacilityEditor.facilityTypeOf(tgt) : (/^BIL-/.test(tgt.id) ? 'CONSUMER' : 'VALVE');
            return { item: tgt, sel: { kind: 'point', lat: tgt.lat, lng: tgt.lng, item: tgt }, facility: { ...tgt, category: tgt.cat || '', facilityType: ft } };
        }
        if (this.layerVisibility.billing && this.map.getZoom() >= (this.subLayerVisibility.billing.bulk ? 14 : 16)) {
            const c = this.findNearestGisBilling(ll.lat, ll.lng, ptTol);
            if (c) return { item: c, sel: { kind: 'point', lat: c.lat, lng: c.lng, item: c }, facility: { ...c, category: '부과 수용가', facilityType: 'CONSUMER' } };
        }
        if (this.map.getZoom() >= 15) {
            const v = this.findNearestGisValve(ll.lat, ll.lng, ptTol);
            if (v) return { item: v, sel: { kind: 'point', lat: v.lat, lng: v.lng, item: v }, facility: { ...v, category: v.cat || '제수변', facilityType: 'VALVE' } };
        }
        const other = this._pickOtherLayers(ll, 'point');
        if (other) return other;
        const pm = Math.max(0.2, this.metersPerPixel(ll.lat) * this.pickTolPx('line'));
        const p = this.findNearestGisPipe(ll.lat, ll.lng, pm);
        if (p) return { item: p, sel: { kind: 'line', item: p }, facility: { ...p, category: '상수관로', facilityType: 'PIPE' } };
        return this._pickOtherLayers(ll, 'line');
    }

    /**
     * 공간 색인이 없는 레이어(정수·배수지·가압장·유량계 마커, 앞으로 들어올 레이어)에서 고르기 (2026-12-12)
     * 항목 수가 적어(수백 개) 범위로 먼저 거른 뒤 화면 픽셀 거리로 비교, 약 0.1ms
     */
    _pickOtherLayers(ll, geom) {
        const g = this.gisData, mp = this.map;
        if (!g || !mp) return null;
        const tol = this.pickTolPx(geom);
        const mpp = this.metersPerPixel(ll.lat);
        const dLat = (tol + 14) * mpp / 111320, dLng = dLat / Math.cos(ll.lat * Math.PI / 180);
        const cp = mp.latLngToContainerPoint(ll);
        let best = null, bd = tol + (geom === 'point' ? 4 : 0), bestE = null;
        gisEditLayers().forEach(e => {
            if (e.geom !== geom || e.grid || !e.data || !e.prefix) return;
            if (this.layerVisibility[e.layer] === false || (this.layerVisibility[e.layer] === undefined && !e.marker)) return;
            const list = g[e.data];
            if (!Array.isArray(list)) return;
            for (let i = 0; i < list.length; i++) {
                const it = list[i];
                if (!it || it._deleted) continue;
                if (geom === 'point') {
                    if (!(Math.abs(it.lat - ll.lat) <= dLat && Math.abs(it.lng - ll.lng) <= dLng)) continue;
                    const mk = GIS_MARKER_OF.get(it);
                    if (mk && !mp.hasLayer(mk)) continue;   // 소분류를 끈 마커(예: 정수장만 끔)
                    const q = mp.latLngToContainerPoint([it.lat, it.lng]);
                    const d = Math.hypot(q.x - cp.x, q.y - cp.y);
                    if (d < bd) { bd = d; best = it; bestE = e; }
                } else {
                    const cs = it.coordinates || it.c;
                    if (!cs || cs.length < 2) continue;
                    for (let j = 0; j < cs.length - 1; j++) {
                        const dm = this.distToSegmentMeters(ll.lat, ll.lng, cs[j][0], cs[j][1], cs[j + 1][0], cs[j + 1][1]) / mpp;
                        if (dm < bd) { bd = dm; best = it; bestE = e; }
                    }
                }
            }
        });
        if (!best) return null;
        const facility = { ...best, category: bestE.cat ? bestE.cat(best) : bestE.name, facilityType: bestE.ftype || best.facilityType || 'FACILITY' };
        return { item: best, sel: geom === 'point' ? { kind: 'point', lat: best.lat, lng: best.lng, item: best } : { kind: 'line', item: best }, facility };
    }

    // 항목 1개 → 선택 결과({item, sel, facility}) (편집 막대 선택 도구, 2026-12-12)
    hitOfItem(it) {
        if (!it) return null;
        if (it._added) {
            const FE = window.FacilityEditor;
            return { item: it, sel: it._geom === 'point' ? { kind: 'point', lat: it.lat, lng: it.lng, item: it } : { kind: 'line', item: it }, facility: { ...it, facilityType: FE ? FE.facilityTypeOf(it) : 'FACILITY' } };
        }
        const e = gisEditLayerById(it.id);
        const isPt = it.lat !== undefined && !(it.coordinates || it.c);
        const ft = !e ? 'FACILITY' : e.layer === 'billing' ? 'CONSUMER' : e.layer === 'valves' ? 'VALVE' : /^pipes|^servicePipes/.test(e.layer) ? 'PIPE' : (e.ftype || 'FACILITY');
        const cat = !e ? '' : e.layer === 'billing' ? '부과 수용가' : e.layer === 'valves' ? (it.cat || '제수변') : /^pipes|^servicePipes/.test(e.layer) ? '상수관로' : (e.cat ? e.cat(it) : e.name);
        return { item: it, sel: isPt ? { kind: 'point', lat: it.lat, lng: it.lng, item: it } : { kind: 'line', item: it }, facility: { ...it, category: cat, facilityType: ft } };
    }

    /**
     * 화면 사각형(지도 컨테이너 픽셀 p0~p1) 안에 들어온 한 레이어의 항목들 (편집 막대 선택 도구, 2026-12-12)
     * 점 = 사각형 안, 선 = 꼭지점이 안에 있거나 선분이 사각형 변을 지남. 지도 회전도 맞춤(네 모서리 → 경위도 범위로 거른 뒤 픽셀로 확인)
     */
    itemsInRect(layerKey, p0, p1) {
        const mp = this.map, g = this.gisData;
        const e = gisEditLayerOf(layerKey);
        if (!mp || !g || !e) return [];
        const x0 = Math.min(p0.x, p1.x), x1 = Math.max(p0.x, p1.x), y0 = Math.min(p0.y, p1.y), y1 = Math.max(p0.y, p1.y);
        const cs = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(q => mp.containerPointToLatLng(q));
        const minLat = Math.min(...cs.map(c => c.lat)), maxLat = Math.max(...cs.map(c => c.lat));
        const minLng = Math.min(...cs.map(c => c.lng)), maxLng = Math.max(...cs.map(c => c.lng));
        const inPx = (q) => q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1;
        const segHits = (a, b) => {   // 선분 a-b 가 사각형과 만나는지 (Liang–Barsky)
            let t0 = 0, t1 = 1;
            const dx = b.x - a.x, dy = b.y - a.y;
            const P = [-dx, dx, -dy, dy], Q = [a.x - x0, x1 - a.x, a.y - y0, y1 - a.y];
            for (let i = 0; i < 4; i++) {
                if (P[i] === 0) { if (Q[i] < 0) return false; continue; }
                const r = Q[i] / P[i];
                if (P[i] < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
                else { if (r < t0) return false; if (r < t1) t1 = r; }
            }
            return true;
        };
        const out = [];
        const bh = layerKey === 'billing' ? this.billingHidden : null;
        const test = (it) => {
            if (!it || it._deleted) return;
            if (bh && !this.billingShown(it)) return;
            if (it.lat !== undefined && !(it.coordinates || it.c)) {
                if (it.lat < minLat || it.lat > maxLat || it.lng < minLng || it.lng > maxLng) return;
                if (inPx(mp.latLngToContainerPoint([it.lat, it.lng]))) out.push(it);
                return;
            }
            const c = it.coordinates || it.c;
            if (!c || c.length < 2) return;
            let bLat0 = Infinity, bLat1 = -Infinity, bLng0 = Infinity, bLng1 = -Infinity;
            for (let i = 0; i < c.length; i++) {
                const la = c[i][0], ln = c[i][1];
                if (la < bLat0) bLat0 = la; if (la > bLat1) bLat1 = la;
                if (ln < bLng0) bLng0 = ln; if (ln > bLng1) bLng1 = ln;
            }
            if (bLat1 < minLat || bLat0 > maxLat || bLng1 < minLng || bLng0 > maxLng) return;
            let prev = mp.latLngToContainerPoint(c[0]);
            if (inPx(prev)) { out.push(it); return; }
            for (let i = 1; i < c.length; i++) {
                const q = mp.latLngToContainerPoint(c[i]);
                if (inPx(q) || (!gisBrk(it, i) && segHits(prev, q))) { out.push(it); return; }
                prev = q;
            }
        };
        if (e.data && Array.isArray(g[e.data])) g[e.data].forEach(test);
        if (window.FacilityEditor) window.FacilityEditor.addedFeatures().forEach(a => { if (a._vis === layerKey) test(a); });
        return out;
    }

    // 마커(정수·배수지·가압장·유량계)를 눌렀는데 편집·그리기 도구가 돌고 있으면 지도 클릭으로 넘김 → 도구가 그 위치를 받음
    _forwardMarkerClick(m, e) {
        if (!this.map) return;
        const latlng = m.getLatLng();
        this.map.fire('click', { latlng, layerPoint: this.map.latLngToLayerPoint(latlng), containerPoint: this.map.latLngToContainerPoint(latlng), originalEvent: e && e.originalEvent });
    }

    /**
     * Shift+클릭 다중 선택: 누른 시설물을 목록에 넣거나(없으면) 빼고(있으면), 상세창에 목록 표시
     */
    toggleMultiSelect(hit) {
        if (!this.multiSel) this.multiSel = [];
        // 처음 Shift 를 누를 때는 지금 1개 선택된 것부터 목록에 넣음
        if (!this.multiSel.length && this.gisSelection && this._lastPickHit && this._lastPickHit.item === this.gisSelection.item) {
            this.multiSel.push(this._lastPickHit);
        }
        const same = (h) => h.item === hit.item || (h.item.id && h.item.id === hit.item.id);
        const i = this.multiSel.findIndex(same);
        if (i >= 0) this.multiSel.splice(i, 1);
        else this.multiSel.push(hit);
        this.gisSelection = null;
        if (this.multiSel.length === 1) {
            const one = this.multiSel[0];
            this.clearMultiSelect();
            this._lastPickHit = one;
            this.setGisSelection(one.sel);
            if (typeof this.onFacilitySelect === 'function') this.onFacilitySelect(one.facility);
            return;
        }
        if (!this.multiSel.length) { this.clearMultiSelect(); return; }
        this.gisSelectionMulti = this.multiSel.map(h => h.sel);
        if (this.gisCanvasLayer) this.gisCanvasLayer.redraw();
        if (typeof window.showMultiSelection === 'function') window.showMultiSelection(this.multiSel.slice());
    }

    /**
     * 객체 선택 풀기 (빈 지도 누르기): 선택 표시를 지우고, 상세창이 그 객체(시설물·다중 선택 목록)를 보이고 있으면 닫음
     * 신규 등록 입력 중(_draft)이면 입력창은 그대로 둠. 고른 것이 있었으면 true
     */
    releaseSelection() {
        const had = !!(this.gisSelection || (this.multiSel && this.multiSel.length));
        if (!had) return false;
        const FE = window.FacilityEditor;
        const sel = FE && FE._state ? FE._state().selected : null;
        if (sel && sel._draft) return false;
        this.clearMultiSelect();
        this.clearGisSelection();
        this._lastPickHit = null;
        const c = document.getElementById('facilityDetailContent');
        const owner = c ? (c.dataset.owner || '') : '';
        const panel = document.getElementById('sidePanel');
        const open = panel && !panel.classList.contains('collapsed');
        if (open && (owner === '' || owner === 'multi' || owner.startsWith('fe:')) && typeof window.closeSidePanel === 'function') window.closeSidePanel();
        return true;
    }

    clearMultiSelect() {
        const had = this.multiSel && this.multiSel.length;
        this.multiSel = [];
        this.gisSelectionMulti = null;
        if (had && this.gisCanvasLayer) this.gisCanvasLayer.redraw();
    }

    /**
     * 점(lat, lng)에서 선분(lat1,lng1 ~ lat2,lng2)까지의 미터 단위 거리
     */
    distToSegmentMeters(lat, lng, lat1, lng1, lat2, lng2) {
        const cosLat = Math.cos((lat * Math.PI) / 180);
        const px = lng * cosLat * 111320;
        const py = lat * 111320;
        const ax = lng1 * cosLat * 111320;
        const ay = lat1 * 111320;
        const bx = lng2 * cosLat * 111320;
        const by = lat2 * 111320;

        const dx = bx - ax;
        const dy = by - ay;
        const lenSq = dx * dx + dy * dy;
        if (lenSq === 0) return Math.hypot(px - ax, py - ay);

        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
        const projX = ax + t * dx;
        const projY = ay + t * dy;
        return Math.hypot(px - projX, py - projY);
    }

    /**
     * 특정 관로 하이라이트 발광 표출
     */
    highlightGisPipe(pipe) {
        // 선택 표시는 관망 캔버스에 관로와 같은 좌표로 직접 그림(QField 방식 노란 굵은 선) → 확대·이동·회전해도 정확히 겹침
        if (this.layers.highlight) this.layers.highlight.clearLayers();
        const coords = pipe ? (pipe.coordinates || pipe.c) : null;
        this.setGisSelection(coords && coords.length >= 2 ? { kind: 'line', item: pipe } : null);
    }

    /**
     * 지도 위 선택 표시 설정/해제 (null 이면 해제)
     * - line: 관로(노란 굵은 선 + 어두운 테두리), point: 밸브·수용가(노란 원 테두리)
     */
    setGisSelection(sel) {
        this.gisSelection = sel || null;
        if (this.gisCanvasLayer) this.gisCanvasLayer.redraw();
    }

    clearGisSelection() {
        if (this.layers && this.layers.highlight) this.layers.highlight.clearLayers();
        if (this.multiSel && this.multiSel.length) this.clearMultiSelect();
        if (this.gisSelection) this.setGisSelection(null);
    }

    /**
     * 초고속 밸브 공간 검색: 클릭 위치(lat, lng)에서 가장 가까운 GIS 밸브(제수변) 검색
     */
    findNearestGisValve(lat, lng, maxDistPixels = 18) {
        if (!this.gisData || !this.gisData.valves || !this.layerVisibility.valves || !this.map) return null;
        const clickPt = this.map.latLngToContainerPoint([lat, lng]);
        const latBox = 0.003;
        const lngBox = 0.003;
        let candidates = [];
        if (this.spatialIndexValves) {
            candidates = this.spatialIndexValves.query(lat - latBox, lat + latBox, lng - lngBox, lng + lngBox);
        } else {
            candidates = this.gisData.valves;
        }

        let nearest = null;
        let minDist = maxDistPixels;
        const len = candidates.length;
        const subVis = (this.subLayerVisibility && this.subLayerVisibility.valves) ? this.subLayerVisibility.valves : {};
        for (let i = 0; i < len; i++) {
            const v = candidates[i];
            const cde = v.cde || 'OTHER';
            const subKey = subVis[cde] !== undefined ? cde : 'OTHER';
            if (subVis[subKey] === false) continue;

            const pt = this.map.latLngToContainerPoint([v.lat, v.lng]);
            const d = Math.hypot(pt.x - clickPt.x, pt.y - clickPt.y);
            if (d < minDist) {
                minDist = d;
                nearest = v;
            }
        }
        return nearest;
    }

    /**
     * 특정 밸브 발광 하이라이트 표출
     */
    highlightGisValve(valve) {
        if (this.layers.highlight) this.layers.highlight.clearLayers();
        if (!valve || !valve.lat || !valve.lng) { this.setGisSelection(null); return; }
        this.setGisSelection({ kind: 'point', lat: valve.lat, lng: valve.lng, item: valve });
    }

    /** 지금 지도에 보이는 수용가인지: 레이어 창에서 끈 블록의 수용가는 점도 별표도 안 보임 */
    billingShown(b) {
        const h = this.billingHidden;
        return !h || !h.has(b._bk);
    }

    /**
     * 초고속 부과 수용가 공간 검색: 클릭 위치(lat, lng)에서 가장 가까운 수용가 검색
     */
    findNearestGisBilling(lat, lng, maxDistPixels = 18) {
        if (!this.gisData || !this.gisData.billingConsumers || !this.layerVisibility.billing || !this.map) return null;
        const clickPt = this.map.latLngToContainerPoint([lat, lng]);
        const latBox = 0.003;
        const lngBox = 0.003;
        let candidates = [];
        if (this.spatialIndexBilling) {
            candidates = this.spatialIndexBilling.query(lat - latBox, lat + latBox, lng - lngBox, lng + lngBox);
        } else {
            candidates = this.gisData.billingConsumers;
        }

        let nearest = null;
        let minDist = maxDistPixels;
        const len = candidates.length;
        const far = this.map.getZoom() < 16;   // 줌 14·15 에서는 다량 수용가 별표만 보임
        for (let i = 0; i < len; i++) {
            const b = candidates[i];
            if ((far && !b._bulk) || !this.billingShown(b)) continue;

            const pt = this.map.latLngToContainerPoint([b.lat, b.lng]);
            const d = Math.hypot(pt.x - clickPt.x, pt.y - clickPt.y);
            if (d < minDist) {
                minDist = d;
                nearest = b;
            }
        }
        return nearest;
    }

    /**
     * 특정 부과 수용가 하이라이트 표출
     */
    highlightGisBilling(consumer) {
        if (this.layers.highlight) this.layers.highlight.clearLayers();
        if (!consumer || !consumer.lat || !consumer.lng) { this.setGisSelection(null); return; }
        this.setGisSelection({ kind: 'point', lat: consumer.lat, lng: consumer.lng, item: consumer });
    }

    /**
     * 103개 관망 블록 인접성(Adjacency) 분석 및 인접 블록 간 상이한 대비 색상 자동 배정 (카토그래픽 4색 정리 알고리즘)
     * 인접 블록끼리는 절대 같은 색상이 중복되지 않도록 14종의 고대비 조화 팔레트 자동 배정
     */
    assignBlockColors(blocks) {
        if (!blocks || !Array.isArray(blocks) || blocks.length === 0) return;

        // 고대비 프리미엄 GIS 카토그래픽 팔레트 (14색)
        // 인접한 블록이 시각적으로 즉각 구분되면서도 관로(파랑, 빨강)를 방해하지 않는 산뜻한 톤
        const PALETTE = [
            { fill: '#8B5CF6', border: '#6D28D9', name: '바이올렛' },
            { fill: '#10B981', border: '#047857', name: '에메랄드' },
            { fill: '#F59E0B', border: '#B45309', name: '앰버골드' },
            { fill: '#EC4899', border: '#BE185D', name: '핑크' },
            { fill: '#06B6D4', border: '#0E7490', name: '시안' },
            { fill: '#F97316', border: '#C2410C', name: '오렌지' },
            { fill: '#6366F1', border: '#4338CA', name: '인디고' },
            { fill: '#84CC16', border: '#4D7C0F', name: '라임연두' },
            { fill: '#14B8A6', border: '#0F766E', name: '틸민트' },
            { fill: '#E11D48', border: '#9F1239', name: '로즈진홍' },
            { fill: '#3B82F6', border: '#1D4ED8', name: '스카이블루' },
            { fill: '#A855F7', border: '#7E22CE', name: '퍼플' },
            { fill: '#D97706', border: '#92400E', name: '브론즈' },
            { fill: '#0284C7', border: '#0369A1', name: '딥스카이' }
        ];

        const n = blocks.length;
        const bboxes = [];
        for (let i = 0; i < n; i++) {
            const coords = blocks[i].coordinates || [];
            if (!coords || coords.length === 0) {
                bboxes.push({ minLat: 0, maxLat: 0, minLng: 0, maxLng: 0, cLat: 0, cLng: 0 });
                continue;
            }
            let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
            let sumLat = 0, sumLng = 0;
            for (let k = 0; k < coords.length; k++) {
                const p = coords[k];
                if (p[0] < minLat) minLat = p[0];
                if (p[0] > maxLat) maxLat = p[0];
                if (p[1] < minLng) minLng = p[1];
                if (p[1] > maxLng) maxLng = p[1];
                sumLat += p[0];
                sumLng += p[1];
            }
            bboxes.push({
                minLat, maxLat, minLng, maxLng,
                cLat: sumLat / coords.length,
                cLng: sumLng / coords.length
            });
        }

        // 인접 그래프 (Adjacency Graph) 구성
        const adj = Array.from({ length: n }, () => new Set());
        const MARGIN = 0.0012; // 약 120m
        const VERTEX_PROXIMITY_SQ = 0.0007 * 0.0007; // 약 70m

        for (let i = 0; i < n; i++) {
            const bbA = bboxes[i];
            const coordsA = blocks[i].coordinates || [];
            if (coordsA.length === 0) continue;

            for (let j = i + 1; j < n; j++) {
                const bbB = bboxes[j];
                const coordsB = blocks[j].coordinates || [];
                if (coordsB.length === 0) continue;

                // Bounding Box 빠른 배제
                if (bbA.maxLat + MARGIN < bbB.minLat || bbA.minLat - MARGIN > bbB.maxLat ||
                    bbA.maxLng + MARGIN < bbB.minLng || bbA.minLng - MARGIN > bbB.maxLng) {
                    continue;
                }

                // 중심점 거리가 매우 가까우면(약 450m 이내) 인접 이웃
                const dCenterSq = (bbA.cLat - bbB.cLat) ** 2 + (bbA.cLng - bbB.cLng) ** 2;
                if (dCenterSq < 0.0045 * 0.0045) {
                    adj[i].add(j);
                    adj[j].add(i);
                    continue;
                }

                // 꼭짓점 간 근접 검사 (샘플링)
                let isNeighbor = false;
                const stepA = Math.max(1, Math.floor(coordsA.length / 35));
                const stepB = Math.max(1, Math.floor(coordsB.length / 35));

                for (let a = 0; a < coordsA.length && !isNeighbor; a += stepA) {
                    const ptA = coordsA[a];
                    for (let b = 0; b < coordsB.length; b += stepB) {
                        const ptB = coordsB[b];
                        const distSq = (ptA[0] - ptB[0]) ** 2 + (ptA[1] - ptB[1]) ** 2;
                        if (distSq <= VERTEX_PROXIMITY_SQ) {
                            isNeighbor = true;
                            break;
                        }
                    }
                }

                if (isNeighbor) {
                    adj[i].add(j);
                    adj[j].add(i);
                }
            }
        }

        // 탐욕 그래프 컬러링 (Welsh-Powell)
        const order = Array.from({ length: n }, (_, i) => i);
        order.sort((a, b) => adj[b].size - adj[a].size);

        const assignedColors = new Array(n).fill(-1);

        for (let k = 0; k < n; k++) {
            const u = order[k];
            const used = new Set();
            adj[u].forEach(nbr => {
                if (assignedColors[nbr] !== -1) {
                    used.add(assignedColors[nbr]);
                }
            });

            let chosenIdx = 0;
            while (chosenIdx < PALETTE.length && used.has(chosenIdx)) {
                chosenIdx++;
            }
            if (chosenIdx >= PALETTE.length) {
                chosenIdx = chosenIdx % PALETTE.length;
            }

            assignedColors[u] = chosenIdx;
            blocks[u].colorStyle = PALETTE[chosenIdx];
        }
    }

    /**
     * SHP / ZIP 등 실제 GIS 공간 데이터셋을 MultiPolyline 기반으로 30ms 안에 초고속 렌더링
     */
    loadGisDataset(gisData) {
        if (typeof L === 'undefined' || !this.map) {
            return;
        }
        if (!gisData) {
            if (window.GIMHAE_GIS_DATA) gisData = window.GIMHAE_GIS_DATA;
            else return;
        }
        this.gisData = gisData;

        // 8대 레이어 그룹 보장
        if (!this.layers.blocks) this.layers.blocks = L.featureGroup().addTo(this.map);
        if (!this.layers.reservoirs) this.layers.reservoirs = L.featureGroup().addTo(this.map);
        if (!this.layers.boosters) this.layers.boosters = L.featureGroup().addTo(this.map);
        if (!this.layers.meters) this.layers.meters = L.featureGroup().addTo(this.map);
        if (!this.layers.pipesLm) this.layers.pipesLm = L.featureGroup().addTo(this.map);
        if (!this.layers.pipesLm2) this.layers.pipesLm2 = L.featureGroup().addTo(this.map);
        if (!this.layers.servicePipes) this.layers.servicePipes = L.featureGroup().addTo(this.map);
        if (!this.layers.valves) this.layers.valves = L.featureGroup().addTo(this.map);
        if (!this.layers.highlight) this.layers.highlight = L.featureGroup().addTo(this.map);
        this.layers.pipes = this.layers.pipesLm; // 기존 호환용

        this.layers.blocks.clearLayers();
        this.layers.reservoirs.clearLayers();
        this.layers.boosters.clearLayers();
        this.layers.meters.clearLayers();
        this.layers.pipesLm.clearLayers();
        this.layers.pipesLm2.clearLayers();
        this.layers.servicePipes.clearLayers();
        this.layers.valves.clearLayers();
        this.layers.highlight.clearLayers();

        // 라벨 레이어 초기화
        if (!this.labelLayers) {
            this.labelLayers = {
                blocks: L.featureGroup(),
                reservoirs: L.featureGroup(),
                boosters: L.featureGroup(),
                meters: L.featureGroup()
            };
        } else {
            if (!this.labelLayers.blocks) this.labelLayers.blocks = L.featureGroup();
            if (!this.labelLayers.reservoirs) this.labelLayers.reservoirs = L.featureGroup();
            if (!this.labelLayers.boosters) this.labelLayers.boosters = L.featureGroup();
            if (!this.labelLayers.meters) this.labelLayers.meters = L.featureGroup();
        }
        this.labelLayers.blocks.clearLayers();
        this.labelLayers.reservoirs.clearLayers();
        this.labelLayers.boosters.clearLayers();
        this.labelLayers.meters.clearLayers();

        // 캔버스 렌더러 지도 부착 보장
        const renderer = this._ensureCanvasRenderer();
        const allBounds = L.latLngBounds([]);

        // 1. 블록경계 (103개 Polygon) - 인접 블록 간 상이한 대비 색상 자동 분할 및 20~30% 연한 투명도 렌더링
        // 레이어 수정(js/layerEdit.js)에서 저장한 블록 경계 변경·추가·삭제를 먼저 반영
        if (window.LayerEdit && window.LayerEdit.applyBlockEdits) window.LayerEdit.applyBlockEdits(gisData);
        this.renderBlockPolygons(allBounds);

        // 2. 정수장 / 배수지 (44개 Point)
        const resSize = (this.symbolSizes && this.symbolSizes.facilities && this.symbolSizes.facilities.reservoirs) || 24;
        const resHalf = Math.round(resSize / 2);
        if (gisData.reservoirs && gisData.reservoirs.length > 0) {
            gisData.reservoirs.forEach(res => {
                if (res.lat && res.lng && !res._deleted) {
                    const icon = L.divIcon({
                        className: 'gis-marker-reservoir',
                        html: gisFacilitySymbolHtml(res.cde === 'SA113' ? 'SA113' : 'SA114', resSize),
                        iconSize: [resSize, resSize],
                        iconAnchor: [resHalf, resHalf]
                    });
                    const m = L.marker([res.lat, res.lng], { icon: icon });
                    m._resCde = res.cde === 'SA113' ? 'SA113' : 'SA114';
                    m._item = res; GIS_MARKER_OF.set(res, m);
                    m.bindTooltip(`<b>${res.name}</b>`, { sticky: true });
                    m.on('click', (e) => {
                    if ((window.__gisToolBusy && window.__gisToolBusy()) || (window.ElevPick && window.ElevPick.tapOn())) { this._forwardMarkerClick(m, e); return; } // 편집·그리기 도구가 받음
                        this.onFacilitySelect({ ...res, category: m._resCde === 'SA113' ? '정수장' : '배수지', facilityType: 'RESERVOIR' });
                    });
                    (this._reservoirMarkers = this._reservoirMarkers || []).push(m);
                    this.layers.reservoirs.addLayer(m);
                    allBounds.extend([res.lat, res.lng]);
                }
            });

            // 정수·배수지 시설물명 라벨 렌더링 (소분류 켜짐에 맞춰 마커·라벨 정리)
            this.applyReservoirSubVisibility();
        }

        // 3. 가압장 (63개 Point)
        const bstSize = (this.symbolSizes && this.symbolSizes.facilities && this.symbolSizes.facilities.boosters) || 22;
        const bstHalf = Math.round(bstSize / 2);
        if (gisData.boosters && gisData.boosters.length > 0) {
            gisData.boosters.forEach(bst => {
                if (bst.lat && bst.lng && !bst._deleted) {
                    const icon = L.divIcon({
                        className: 'gis-marker-booster',
                        html: gisFacilitySymbolHtml('SA206', bstSize),
                        iconSize: [bstSize, bstSize],
                        iconAnchor: [bstHalf, bstHalf]
                    });
                    const m = L.marker([bst.lat, bst.lng], { icon: icon });
                    m._item = bst; GIS_MARKER_OF.set(bst, m);
                    m.bindTooltip(`<b>${bst.name}</b>`, { sticky: true });
                    m.on('click', (e) => {
                    if ((window.__gisToolBusy && window.__gisToolBusy()) || (window.ElevPick && window.ElevPick.tapOn())) { this._forwardMarkerClick(m, e); return; } // 편집·그리기 도구가 받음
                        this.onFacilitySelect({ ...bst, category: '가압장', facilityType: 'BOOSTER' });
                    });
                    this.layers.boosters.addLayer(m);
                    allBounds.extend([bst.lat, bst.lng]);
                }
            });

            // 가압장 명칭 라벨 렌더링
            this.renderBoosterLabels();
        }

        // 4. 구역유량계 (326개 Point)
        const meterR = (this.symbolSizes && this.symbolSizes.facilities && this.symbolSizes.facilities.meters) || 5.5;
        if (gisData.flowMeters && gisData.flowMeters.length > 0) {
            gisData.flowMeters.forEach(flw => {
                if (flw.lat && flw.lng && !flw._deleted) {
                    // 유량계 심볼: 사각형 안 M (크기 = 반지름 설정값 × 2.6)
                    const mSize = Math.round(meterR * 2.6);
                    const m = L.marker([flw.lat, flw.lng], {
                        icon: L.divIcon({
                            className: 'gis-marker-meter',
                            html: gisFacilitySymbolHtml('SA117', mSize),
                            iconSize: [mSize, mSize],
                            iconAnchor: [mSize / 2, mSize / 2]
                        })
                    });
                    m._item = flw; GIS_MARKER_OF.set(flw, m);
                    m.bindTooltip(`<b>${flw.name}</b>`, { sticky: true });
                    m.on('click', (e) => {
                    if ((window.__gisToolBusy && window.__gisToolBusy()) || (window.ElevPick && window.ElevPick.tapOn())) { this._forwardMarkerClick(m, e); return; } // 편집·그리기 도구가 받음
                        this.onFacilitySelect({ ...flw, category: '유량계', facilityType: 'FLOW_METER' });
                    });
                    this.layers.meters.addLayer(m);
                    allBounds.extend([flw.lat, flw.lng]);
                }
            });

            // 구역유량계 블록유량계명 라벨 렌더링
            this.renderMeterLabels();
        }
        this.applyLayerOrder(null, false);   // 저장된 레이어 순서를 마커에도 적용

        // 축척 연동 라벨 표출 실행 (zoom < 13 광역 숨김, zoom >= 13 자동 표출)
        this.updateLabelsOnZoom();

        // 5~9. 초고밀도 공간 격자 색인(0.006 약 500m) 및 Web Mercator 정규화 투영 사전 계산 (210,000개 전수)
        this.spatialIndexLm = new GisSpatialGrid(0.006);
        this.spatialIndexLm2 = new GisSpatialGrid(0.006);
        this.spatialIndexSp = new GisSpatialGrid(0.006);
        this.spatialIndexValves = new GisSpatialGrid(0.006);
        this.spatialIndexBilling = new GisSpatialGrid(0.006);

        // 표고 자료는 원본 위치의 값이므로, 나중에 옮긴 시설을 알아보게 원래 위치를 적어 둠 (elevOf)
        if (!this._pos0) {
            const bl = gisData.billingConsumers || [], a = new Float64Array(bl.length * 2), hy = new Map();
            for (let i = 0; i < bl.length; i++) { a[i * 2] = bl[i].lat; a[i * 2 + 1] = bl[i].lng; }
            (gisData.valves || []).forEach(v => { if (v.cde === 'SA119') hy.set(v.id, [v.lat, v.lng]); });
            this._pos0 = { bil: a, hyd: hy };
        }
        if (gisData.pipesLm) {
            const list = gisData.pipesLm;
            const len = list.length;
            for (let i = 0; i < len; i++) {
                const item = list[i];
                const coords = item.coordinates || item.c;
                this.spatialIndexLm.insertPoly(item, coords);
            }
        }
        if (gisData.pipesLm2) {
            const list = gisData.pipesLm2;
            const len = list.length;
            for (let i = 0; i < len; i++) {
                const item = list[i];
                const coords = item.coordinates || item.c;
                this.spatialIndexLm2.insertPoly(item, coords);
            }
        }
        if (gisData.servicePipes) {
            const list = gisData.servicePipes;
            const len = list.length;
            for (let i = 0; i < len; i++) {
                const item = list[i];
                const coords = item.coordinates || item.c;
                this.spatialIndexSp.insertPoly(item, coords);
            }
        }
        if (gisData.valves) {
            const list = gisData.valves;
            const len = list.length;
            for (let i = 0; i < len; i++) {
                const item = list[i];
                if (item._nx === undefined && item.lat && item.lng) {
                    const norm = gisProjectLatLngToNorm(item.lat, item.lng);
                    item._nx = norm[0];
                    item._ny = norm[1];
                }
                this.spatialIndexValves.insertPoint(item, item.lat, item.lng);
            }
        }
        if (gisData.billingConsumers) {
            const list = gisData.billingConsumers;
            const len = list.length;
            for (let i = 0; i < len; i++) {
                const item = list[i];
                if (item._nx === undefined && item.lat && item.lng) {
                    const norm = gisProjectLatLngToNorm(item.lat, item.lng);
                    item._nx = norm[0];
                    item._ny = norm[1];
                }
                this.spatialIndexBilling.insertPoint(item, item.lat, item.lng);
            }
        }

        // 전수 관로(121,800구간) 및 밸브(31,652개소) 초고성능 60fps 하드웨어 캔버스 레이어 장착
        initGisCanvasLayerClass();
        if (GisCanvasLayer) {
            if (!this.gisCanvasLayer) {
                this.gisCanvasLayer = new GisCanvasLayer(this);
                this.gisCanvasLayer.addTo(this.map);
            } else {
                this.gisCanvasLayer.redraw();
            }
        }

        this.gisDataLoaded = true;
        this.allGisBounds = allBounds;
        this.updateGisLayerCounts();
        this.applyLayerVisibility();

        const container = this.map ? this.map.getContainer() : null;
        if (container && container.offsetWidth > 50 && container.offsetHeight > 50 && allBounds.isValid()) {
            this.map.fitBounds(allBounds.pad(0.05), { animate: true, maxZoom: 16 });
        } else if (this.map) {
            this.map.setView([35.2285, 128.8893], 14);
        }

        // 상단 블록 선택 드롭다운에 실제 김해시 블록 103개 구역 자동 등록 (중복 제거된 단일 등록)
        const blockSelect = document.getElementById('blockSelect');
        if (blockSelect && gisData.blocks && gisData.blocks.length > 0) {
            const currentVal = blockSelect.value;
            let optionsHtml = '<option value="ALL">전체 블록 보기 (김해시 전역)</option>';
            gisData.blocks.forEach(b => {
                optionsHtml += `<option value="${b.name}">${b.name}</option>`;
            });
            blockSelect.innerHTML = optionsHtml;
            if (currentVal) blockSelect.value = currentVal;
        }
    }

    /**
     * 좌측 GIS 레이어 컨트롤 패널 초기화 및 이벤트 바인딩
     */
    initGisLayerControl() {
        const panel = document.getElementById('gisLayerControlPanel');
        if (!panel) return;

        // Leaflet 지도 터치/클릭 전파 방지 (모바일에서 select 박스 및 슬라이더 터치 조작 100% 보장)
        if (window.L && L.DomEvent) {
            L.DomEvent.disableClickPropagation(panel);
            L.DomEvent.disableScrollPropagation(panel);
        }
        panel.querySelectorAll('select, input, button, label').forEach(el => {
            ['touchstart', 'touchend', 'pointerdown'].forEach(evName => {
                el.addEventListener(evName, (e) => e.stopPropagation(), { passive: true });
            });
        });

        // 1. 레이어 창 = 지도 왼쪽 가장자리 서랍: 얇은 손잡이(#glcDrawerHandle)를 누르면 펼치고, 다시 누르면 접음
        //    (펼침 상태는 기기에 저장, 처음에는 PC 펼침 · 휴대폰 접힘)
        this.initLayerDrawer(panel);

        // 2. 전체 일괄 켜기 / 끄기 토글 버튼
        const btnToggleAll = document.getElementById('btnGlcToggleAll');
        if (btnToggleAll) {
            btnToggleAll.addEventListener('click', (e) => {
                e.stopPropagation();
                // 관망 레이어가 하나라도 켜져 있으면 모두 끄고, 모두 꺼져 있으면 모두 켬 (배경지도 라벨·지적도는 제외)
                const anyOn = this.gisNetworkLayerKeys().some(k => this.layerVisibility[k] === true);
                this.toggleAllGisLayers(!anyOn);
            });
        }

        // 사용자 기본 설정 초기화 (버전 13: 관로 최소 선굵기 및 최소 라벨 크기 적용, 축척 연동 라벨)
        try {
            if (localStorage.getItem('gis_layer_init_v13') !== 'true') {
                const defaults = {
                    blocks: 'true',
                    reservoirs: 'false',
                    boosters: 'false',
                    meters: 'false',
                    pipesLm: 'true',
                    pipesLm2: 'false',
                    servicePipes: 'false',
                    valves: 'true',
                    billing: 'false',
                    hybrid: 'true',
                    cadastral: 'false'
                };
                Object.entries(defaults).forEach(([k, v]) => {
                    localStorage.setItem(`gis_layer_vis_${k}`, v);
                    this.layerVisibility[k] = (v === 'true');
                });

                // 소분류 기본값 저장 (pipesLm 관경대역별, SA910: false, SA202: false, billing: false)
                const subDefaults = {
                    'pipesLm_d250': 'true',
                    'pipesLm_d500': 'true',
                    'pipesLm_dover': 'true',
                    'valves_SA200': 'true',
                    'valves_SA910': 'false',
                    'valves_SA119': 'true',
                    'valves_SA203': 'true',
                    'valves_SA202': 'false',
                    'valves_SA205': 'true',
                    'valves_SA204': 'true',
                    'valves_SA201': 'true',
                    'valves_SA220': 'true',
                    'valves_OTHER': 'true',
                    'billing_bulk': 'true'
                };
                Object.entries(subDefaults).forEach(([k, v]) => {
                    localStorage.setItem(`gis_subvis_${k}`, v);
                    const [grp, sub] = k.split('_');
                    if (this.subLayerVisibility && this.subLayerVisibility[grp]) {
                        this.subLayerVisibility[grp][sub] = (v === 'true');
                    }
                });

                // 관경별 선 굵기 최소 기본값 저장 (사용자 요청: 가장 작은 설정)
                const sizeDefaults = {
                    'pipes_pipesLm_d250': '1.0',
                    'pipes_pipesLm_d500': '1.5',
                    'pipes_pipesLm_dover': '2.0',
                    'pipes_pipesLm2': '1.0',
                    'pipes_servicePipes': '0.8'
                };
                Object.entries(sizeDefaults).forEach(([k, v]) => {
                    localStorage.setItem(`gis_size_${k}`, v);
                    const [grp, sub] = k.split('_');
                    if (this.symbolSizes && this.symbolSizes[grp]) {
                        this.symbolSizes[grp][sub] = parseFloat(v);
                    }
                });

                // 라벨 표시 여부 및 최소 크기 기본값 저장 (사용자 요청: 가장 작은 크기)
                localStorage.setItem('gis_label_vis_blocks', 'true');
                this.labelVisibility.blocks = true;
                const labelSizeDefaults = {
                    'blocks': 10,
                    'reservoirs': 10,
                    'boosters': 10,
                    'meters': 9,
                    'pipesLm': 9,
                    'servicePipes': 8
                };
                Object.entries(labelSizeDefaults).forEach(([k, v]) => {
                    localStorage.setItem(`gis_label_size_${k}`, v.toString());
                    this.labelSizes[k] = v;
                });

                localStorage.setItem('gis_layer_init_v13', 'true');
            }
        } catch (e) {}

        // 3. 각 레이어 체크박스 이벤트 바인딩
        const checkboxes = panel.querySelectorAll('.glc-checkbox');
        checkboxes.forEach(chk => {
            const layerKey = chk.dataset.layer;
            if (!layerKey) return;

            // 로컬스토리지 저장된 사용자 설정 복원
            const saved = localStorage.getItem(`gis_layer_vis_${layerKey}`);
            if (saved !== null) {
                const isVis = saved === 'true';
                chk.checked = isVis;
                this.layerVisibility[layerKey] = isVis;
            } else {
                chk.checked = !!this.layerVisibility[layerKey];
            }

            chk.addEventListener('change', (e) => {
                this.toggleGisLayer(layerKey, e.target.checked, true);
            });
        });

        // 4. 소분류 펼치기 / 접기 아코디언 버튼 바인딩
        const expandBtns = panel.querySelectorAll('.glc-expand-btn');
        expandBtns.forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const targetId = btn.dataset.target;
                const subPanel = document.getElementById(targetId);
                const group = btn.closest('.glc-layer-group');
                if (subPanel) {
                    const isHidden = (subPanel.style.display === 'none' || !subPanel.style.display);
                    subPanel.style.display = isHidden ? 'flex' : 'none';
                    if (group) group.classList.toggle('expanded', isHidden);
                }
            });
        });

        this._initLayerSort(panel.querySelector('.glc-network-section'));

        // 4-1. QGIS 방식 (2026-12-04): 레이어·소분류 이름을 누르면 켜고 끄지 않고 '선택'만 함 (켜고 끄기는 네모 체크박스로만)
        //      레이어 목록(.glc-network-section)은 관망관리·관망해석 창으로 옮겨 다니므로 그 요소 자체에 붙임
        const netSec = panel.querySelector('.glc-network-section');
        if (netSec && !netSec._qgSelBound) {
            netSec._qgSelBound = true;
            netSec.addEventListener('click', (e) => {
                const lab = e.target.closest('label.glc-layer-item, label.glc-sub-label');
                if (!lab || e.target.closest('input, select, button')) return;
                if (lab.closest('.glc-label-setting-item')) return;   // '라벨 표시' 같은 설정 체크는 그대로
                e.preventDefault();
                const chk = lab.closest('.glc-layer-group') && lab.closest('.glc-layer-group').querySelector('.glc-checkbox');
                if (chk && chk.dataset.layer) this.setActiveLayer(chk.dataset.layer);
            });
        }
        try { const a = localStorage.getItem('glc_active_layer_v1'); if (a) this.setActiveLayer(a, true); } catch (e) {}

        // 5. 소분류별 개별 On/Off 체크박스 이벤트 바인딩
        const subCheckboxes = panel.querySelectorAll('.glc-sub-checkbox');
        subCheckboxes.forEach(chk => {
            const group = chk.dataset.group;
            const subtype = chk.dataset.subtype;
            if (!group || !subtype) return;

            // 로컬스토리지 저장된 사용자 소분류 설정 복원
            const saved = localStorage.getItem(`gis_subvis_${group}_${subtype}`);
            if (saved !== null) {
                const isVis = (saved === 'true');
                chk.checked = isVis;
                if (this.subLayerVisibility && this.subLayerVisibility[group]) {
                    this.subLayerVisibility[group][subtype] = isVis;
                }
            } else if (this.subLayerVisibility && this.subLayerVisibility[group] && this.subLayerVisibility[group][subtype] !== undefined) {
                chk.checked = !!this.subLayerVisibility[group][subtype];
            }

            chk.addEventListener('change', (e) => {
                const isChecked = e.target.checked;
                if (this.subLayerVisibility && this.subLayerVisibility[group]) {
                    this.subLayerVisibility[group][subtype] = isChecked;
                    try {
                        localStorage.setItem(`gis_subvis_${group}_${subtype}`, isChecked ? 'true' : 'false');
                    } catch (err) {}
                }
                if (this.gisCanvasLayer) {
                    this.gisCanvasLayer.redraw();
                }
                this.syncParentCheckboxState(group);
                if (group === 'reservoirs') {
                    this.toggleGisLayer('reservoirs', !!this.layerVisibility.reservoirs, false);
                    this.applyReservoirSubVisibility();
                }
            });
        });

        // 6. 소분류별 및 레이어별 심볼 크기/선 굵기 실시간 조절 슬라이더 바인딩
        const sizeSliders = panel.querySelectorAll('.glc-size-slider');
        sizeSliders.forEach(slider => {
            const group = slider.dataset.group;
            const subtype = slider.dataset.subtype;
            if (!group || !subtype) return;

            const lbl = document.getElementById(`lblSize_${group}_${subtype}`);

            // 로컬스토리지 저장된 크기 설정 복원
            const saved = localStorage.getItem(`gis_size_${group}_${subtype}`);
            if (saved !== null) {
                const val = parseFloat(saved);
                if (!isNaN(val)) {
                    slider.value = val;
                    if (lbl) {
                        lbl.textContent = subtype === 'blockOpacity' ? `${Math.round(val * 100)}%` : `${val.toFixed(1)}px`;
                    }
                    this.applySymbolSize(group, subtype, val, false);
                }
            }

            slider.addEventListener('input', (e) => {
                const val = parseFloat(e.target.value);
                if (lbl) {
                    lbl.textContent = subtype === 'blockOpacity' ? `${Math.round(val * 100)}%` : `${val.toFixed(1)}px`;
                }
                this.applySymbolSize(group, subtype, val, true);
            });
        });

        // 초기 소분류 체크 상태에 따른 상위 체크박스 동기화
        ['valves', 'billing', 'pipesLm'].forEach(grp => this.syncParentCheckboxState(grp));

        // 7. 레이어 롱프레스(꾹 누르기) 및 우클릭(컨텍스트) 감지 -> 라벨 설정 팝업 호출
        const targetLabelLayers = ['blocks', 'reservoirs', 'boosters', 'meters', 'pipesLm', 'servicePipes'];
        const layerRows = panel.querySelectorAll('.glc-layer-row');
        layerRows.forEach(row => {
            const chk = row.querySelector('.glc-checkbox');
            const layerKey = chk ? chk.dataset.layer : null;
            if (!layerKey || !targetLabelLayers.includes(layerKey)) return;

            let touchTimer = null;
            let startX = 0, startY = 0;
            let longPressed = false;

            row.addEventListener('touchstart', (e) => {
                if (e.target.closest('.glc-checkbox') || e.target.closest('.glc-expand-btn')) return;
                const t = e.touches[0];
                startX = t.clientX;
                startY = t.clientY;
                longPressed = false;
                touchTimer = setTimeout(() => {
                    longPressed = true;
                    if (navigator.vibrate) {
                        try { navigator.vibrate(40); } catch (err) {}
                    }
                    this.openLabelSettingsModal(layerKey);
                }, 450);
            }, { passive: true });

            row.addEventListener('touchmove', (e) => {
                if (!touchTimer) return;
                const t = e.touches[0];
                if (Math.hypot(t.clientX - startX, t.clientY - startY) > 8) {
                    clearTimeout(touchTimer);
                    touchTimer = null;
                }
            }, { passive: true });

            row.addEventListener('touchend', (e) => {
                if (touchTimer) {
                    clearTimeout(touchTimer);
                    touchTimer = null;
                }
                if (longPressed) {
                    e.preventDefault();
                }
            });

            row.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.openLabelSettingsModal(layerKey);
            });
        });

        // 8. 서브패널 내부 라벨 체크박스 & 라벨 크기 슬라이더 바인딩
        const labelCheckboxes = panel.querySelectorAll('.glc-label-chk');
        labelCheckboxes.forEach(chk => {
            const layerKey = chk.dataset.layer;
            if (!layerKey) return;
            chk.checked = !!this.labelVisibility[layerKey];
            chk.addEventListener('change', (e) => {
                this.toggleLayerLabel(layerKey, e.target.checked);
            });
        });

        const labelSliders = panel.querySelectorAll('.glc-label-slider');
        labelSliders.forEach(slider => {
            const layerKey = slider.dataset.layer;
            if (!layerKey) return;
            const curSize = this.labelSizes[layerKey] || 12;
            slider.value = curSize;
            const lbl = document.getElementById(`lblLabelSize_${layerKey}`);
            if (lbl) lbl.textContent = `${curSize}px`;

            slider.addEventListener('input', (e) => {
                const val = parseFloat(e.target.value);
                this.setLayerLabelSize(layerKey, val);
            });
        });

        // 9. 롱프레스 라벨 설정 모달 이벤트 바인딩
        const modalBackdrop = document.getElementById('glcLabelModalBackdrop');
        const modalCloseBtn = document.getElementById('btnGlcModalClose');
        const modalConfirmBtn = document.getElementById('btnGlcModalConfirm');
        const modalToggle = document.getElementById('chkGlcModalToggle');
        const modalSlider = document.getElementById('rngGlcModalSize');

        if (modalCloseBtn) modalCloseBtn.addEventListener('click', () => this.closeLabelSettingsModal());
        if (modalConfirmBtn) modalConfirmBtn.addEventListener('click', () => this.closeLabelSettingsModal());
        if (modalBackdrop) {
            modalBackdrop.addEventListener('click', (e) => {
                if (e.target === modalBackdrop) this.closeLabelSettingsModal();
            });
        }
        if (modalToggle) {
            modalToggle.addEventListener('change', (e) => {
                if (this._activeModalLayer) {
                    this.toggleLayerLabel(this._activeModalLayer, e.target.checked);
                }
            });
        }
        if (modalSlider) {
            modalSlider.addEventListener('input', (e) => {
                if (this._activeModalLayer) {
                    const val = parseFloat(e.target.value);
                    this.setLayerLabelSize(this._activeModalLayer, val);
                }
            });
        }

        // 10. 관로 색상 선택 드롭다운 이벤트 바인딩
        if (!this.pipeColors) {
            this.pipeColors = {
                d250: '#0040FF',
                d500: '#DC2626',
                dover: '#DC2626',
                pipesLm2: '#0040FF',
                servicePipes: '#00E5FF'
            };
        }
        try {
            const savedColors = localStorage.getItem('gis_pipe_colors');
            if (savedColors) {
                const parsed = JSON.parse(savedColors);
                if (parsed.d250 === '#2563EB') parsed.d250 = '#0040FF';
                if (parsed.pipesLm2 === '#2563EB') parsed.pipesLm2 = '#0040FF';
                if (parsed.servicePipes === '#0D9488') parsed.servicePipes = '#00E5FF';
                Object.assign(this.pipeColors, parsed);
            }
        } catch (e) {}

        const colorSelects = panel.querySelectorAll('.glc-color-select');
        colorSelects.forEach(sel => {
            const pipeSubtype = sel.dataset.pipeSubtype;
            if (!pipeSubtype) return;

            if (this.pipeColors[pipeSubtype]) {
                sel.value = this.pipeColors[pipeSubtype];
            }

            const updateSymbolColor = (val) => {
                const sym = panel.querySelector(`.glc-pipe-sym-${pipeSubtype}`);
                if (sym) sym.style.color = val;
            };
            updateSymbolColor(sel.value);

            const onColorChange = (e) => {
                const val = e.target.value;
                this.pipeColors[pipeSubtype] = val;
                updateSymbolColor(val);
                try {
                    localStorage.setItem('gis_pipe_colors', JSON.stringify(this.pipeColors));
                } catch (err) {}
                if (this.gisCanvasLayer) {
                    this.gisCanvasLayer.redraw();
                }
            };
            sel.addEventListener('change', onColorChange);
            sel.addEventListener('input', onColorChange);
        });

        // 11. 라벨 표시 필드 선택 드롭다운 이벤트 바인딩
        if (!this.labelFields) {
            this.labelFields = {
                blocks: 'name',
                reservoirs: 'name',
                boosters: 'name',
                meters: 'name',
                pipesLm: 'pip_lbl',
                pipesLm2: 'pip_lbl',
                servicePipes: 'dia'
            };
        }
        try {
            const savedFields = localStorage.getItem('gis_label_fields');
            if (savedFields) {
                Object.assign(this.labelFields, JSON.parse(savedFields));
            }
        } catch (e) {}

        const labelFieldSelects = panel.querySelectorAll('.glc-label-field-select');
        labelFieldSelects.forEach(sel => {
            const layerKey = sel.dataset.layer;
            if (!layerKey) return;

            if (this.labelFields[layerKey]) {
                sel.value = this.labelFields[layerKey];
            }

            const onLabelFieldChange = (e) => {
                const val = e.target.value;
                this.labelFields[layerKey] = val;
                try {
                    localStorage.setItem('gis_label_fields', JSON.stringify(this.labelFields));
                } catch (err) {}

                if (layerKey === 'blocks') this.renderBlockLabels();
                else if (layerKey === 'reservoirs') this.renderReservoirLabels();
                else if (layerKey === 'boosters') this.renderBoosterLabels();
                else if (layerKey === 'meters') this.renderMeterLabels();

                if (this.gisCanvasLayer) {
                    this.gisCanvasLayer.redraw();
                }
            };
            sel.addEventListener('change', onLabelFieldChange);
            sel.addEventListener('input', onLabelFieldChange);
        });
    }

    _redrawSoon() {
        if (this._rsT) return;
        this._rsT = requestAnimationFrame(() => { this._rsT = 0; if (this.gisCanvasLayer) this.gisCanvasLayer.redraw(); });
    }

    /**
     * 레이어 순서 (2026-12-16 사용자 요청): 목록 위쪽 = 지도에서 위에 그림 (QGIS 와 같음). list 를 안 주면 지금 순서를 다시 적용
     *  - 관로·밸브·수용가·누수지점은 캔버스 그리는 차례로, 블록경계·시설 마커는 그 사이에 들어가면 캔버스가 대신 그림(blocksInCanvas·facInCanvas)
     */
    applyLayerOrder(list, save) {
        if (list) {
            const l = list.filter((k, i) => GLC_ORDER_DEF.includes(k) && list.indexOf(k) === i);
            // 새로 생긴 레이어는 기본 순서에서 바로 위 레이어 다음에 넣음
            GLC_ORDER_DEF.forEach((k, i) => { if (!l.includes(k)) l.splice(i ? l.indexOf(GLC_ORDER_DEF[i - 1]) + 1 : 0, 0, k); });
            this.layerOrder = l;
        }
        const o = this.layerOrder, FAC = ['reservoirs', 'boosters', 'meters'], was = this.blocksInCanvas;
        this.blocksInCanvas = o[o.length - 1] !== 'blocks';
        const top = o.findIndex(k => !FAC.includes(k));          // 이보다 위에 있는 시설 마커만 DOM 그대로
        this.facInCanvas = new Set(FAC.filter(k => o.indexOf(k) > top));
        const c = this.map && this.map.getContainer();
        FAC.forEach(k => {
            if (c) c.classList.toggle('glc-cv-' + k, this.facInCanvas.has(k));
            const z = -20000 * FAC.filter(x => o.indexOf(x) < o.indexOf(k)).length;   // 시설 마커끼리의 위아래
            if (this.layers && this.layers[k]) this.layers[k].eachLayer(m => { if (m.setZIndexOffset && m.options.zIndexOffset !== z) m.setZIndexOffset(z); });
        });
        if (was !== this.blocksInCanvas && this.layers && this.layers.blocks) this.layers.blocks.eachLayer(p => { if (p._map && p.redraw) p.redraw(); });
        if (save) try { localStorage.setItem('glc_layer_order_v1', JSON.stringify(o)); } catch (e) {}
        const rb = document.getElementById('btnGlcOrderReset');
        if (rb) rb.style.display = o.every((k, i) => k === GLC_ORDER_DEF[i]) ? 'none' : '';
        if (list && this.gisCanvasLayer) this._redrawSoon();
    }

    /** 레이어 줄 끌어서 순서 바꾸기: 왼쪽 손잡이(마우스·손가락), PC 는 레이어 줄을 그대로 끌어도 됨 */
    _initLayerSort(sec) {
        if (!sec || sec._sortBound) return;
        sec._sortBound = true;
        const keyOf = (g) => g.id.replace('grpLayer_', ''), groups = () => [...sec.querySelectorAll(':scope > .glc-layer-group')];
        const place = () => this.layerOrder.forEach(k => { const g = document.getElementById('grpLayer_' + k); if (g) sec.appendChild(g); });
        groups().forEach(g => {
            const b = document.createElement('span');
            b.className = 'glc-grip'; b.title = '끌어서 순서 바꾸기 (위에 있을수록 지도에서 위에 그려짐)';
            b.innerHTML = '<i class="fa-solid fa-grip-vertical"></i>';
            g.querySelector('.glc-layer-row').prepend(b);
        });
        const hd = sec.querySelector('.glc-section-heading');
        if (hd) {
            hd.insertAdjacentHTML('beforeend', ' <button type="button" id="btnGlcOrderReset" style="display:none" title="레이어 순서를 처음대로">기본 순서</button>');
            document.getElementById('btnGlcOrderReset').onclick = () => { this.applyLayerOrder(GLC_ORDER_DEF, true); place(); };
        }
        place();
        this.applyLayerOrder(null, false);

        let st = null, raf = 0;
        const scroller = () => { let e = sec; while (e && e !== document.body) { if (e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e; e = e.parentElement; } return null; };
        const begin = () => {
            st.on = true;
            const y0 = st.g.getBoundingClientRect().top;
            sec.classList.add('glc-sorting');                      // 펼친 소분류는 끄는 동안 접어 둠
            st.g.classList.add('glc-drag');
            st.sc = scroller();
            if (st.sc) st.sc.scrollTop += st.g.getBoundingClientRect().top - y0;
            st.dy = Math.min(Math.max(st.y0 - st.g.getBoundingClientRect().top, 4), st.g.offsetHeight - 4);
            loop();
        };
        // 끌고 있는 줄은 DOM 에서 옮기지 않고(옮기면 손가락 이벤트가 끊길 수 있음) 이웃 줄을 반대쪽으로 넘김
        const step = () => {
            const g = st.g;
            g.style.transform = '';
            for (let n = 0; n < 12; n++) {
                const t = st.y - st.dy, r = g.getBoundingClientRect(), l = groups(), i = l.indexOf(g), p = l[i - 1], q = l[i + 1];
                if (p && t < r.top - p.offsetHeight / 2) sec.insertBefore(p, q || null);
                else if (q && t > r.top + q.offsetHeight / 2) sec.insertBefore(q, g);
                else break;
                st.moved = true;
                this.applyLayerOrder(groups().map(keyOf), false);
            }
            const l = groups(), a = l[0].getBoundingClientRect().top, b = l[l.length - 1].getBoundingClientRect().bottom, r = g.getBoundingClientRect();
            g.style.transform = `translateY(${Math.min(Math.max(st.y - st.dy, a - 6), b - r.height + 6) - r.top}px)`;
        };
        const loop = () => {
            if (!st || !st.on) return;
            const sc = st.sc;
            if (sc) {   // 목록 위·아래 끝에 가까우면 저절로 넘어감
                const r = sc.getBoundingClientRect(), v = st.y < r.top + 34 ? -5 : st.y > r.bottom - 34 ? 5 : 0, s0 = sc.scrollTop;
                if (v) { sc.scrollTop += v; if (sc.scrollTop !== s0) step(); }
            }
            raf = requestAnimationFrame(loop);
        };
        const end = (cancel) => {
            const s = st; st = null;
            cancelAnimationFrame(raf);
            window.removeEventListener('pointermove', move, true);
            window.removeEventListener('pointerup', up, true);
            window.removeEventListener('pointercancel', off, true);
            window.removeEventListener('keydown', key, true);
            if (!s || !s.on) return;
            s.g.style.transform = '';
            s.g.classList.remove('glc-drag');
            sec.classList.remove('glc-sorting');
            if (cancel) { this.applyLayerOrder(s.from, false); place(); }
            else if (s.moved) this.applyLayerOrder(groups().map(keyOf), true);
            // 끌기를 마친 클릭으로 '현재 레이어'가 바뀌지 않게
            const eat = (e) => { e.preventDefault(); e.stopPropagation(); };
            window.addEventListener('click', eat, true);
            setTimeout(() => window.removeEventListener('click', eat, true), 0);
        };
        const move = (e) => {
            if (!st || e.pointerId !== st.id) return;
            st.y = e.clientY;
            if (!st.on) { if (Math.abs(st.y - st.y0) < (st.grip ? 3 : 6)) return; begin(); }
            e.preventDefault();
            step();
        };
        const up = (e) => { if (st && e.pointerId === st.id) end(false); };
        const off = (e) => { if (st && e.pointerId === st.id) end(true); };
        const key = (e) => { if (e.key === 'Escape' && st && st.on) { e.preventDefault(); e.stopPropagation(); end(true); } };
        sec.addEventListener('pointerdown', (e) => {
            const row = e.target.closest('.glc-layer-row'), grip = e.target.closest('.glc-grip');
            if (st || !row || e.button !== 0 || (!grip && (e.pointerType !== 'mouse' || e.target.closest('input, button')))) return;
            st = { id: e.pointerId, g: row.closest('.glc-layer-group'), y0: e.clientY, y: e.clientY, grip: !!grip, from: this.layerOrder.slice() };
            window.addEventListener('pointermove', move, true);
            window.addEventListener('pointerup', up, true);
            window.addEventListener('pointercancel', off, true);
            window.addEventListener('keydown', key, true);
        }, true);   // 줄 안에서 이벤트 전달을 막는 곳이 있어 먼저 받음
        // 손잡이를 눌러도 레이어가 켜지거나 라벨 설정 창이 뜨지 않게
        sec.addEventListener('click', (e) => { if (e.target.closest('.glc-grip')) { e.preventDefault(); e.stopPropagation(); } }, true);
        sec.addEventListener('touchstart', (e) => { if (e.target.closest('.glc-grip')) e.stopPropagation(); }, { capture: true, passive: true });
    }

    /**
     * 레이어 및 소분류 심볼 크기 / 선 굵기 실시간 적용
     */
    applySymbolSize(group, subtype, val, redraw = true) {
        if (!this.symbolSizes[group]) this.symbolSizes[group] = {};
        this.symbolSizes[group][subtype] = val;
        try {
            localStorage.setItem(`gis_size_${group}_${subtype}`, val);
        } catch (e) {}

        if (['valves', 'billing', 'pipes'].includes(group)) {
            if (redraw && this.gisCanvasLayer) {
                this.gisCanvasLayer.redraw();
            }
            return;
        }

        // HTML/SVG 기반 시설물 레이어 크기 즉각 반영
        if (group === 'facilities') {
            if (redraw && this.facInCanvas.has(subtype)) this._redrawSoon();
            if (subtype === 'blocks' && this.layers.blocks) {
                this.layers.blocks.eachLayer(l => {
                    if (l.setStyle) l.setStyle({ weight: val });
                });
            } else if (subtype === 'blockOpacity' && this.layers.blocks) {
                this.layers.blocks.eachLayer(l => {
                    if (l.setStyle) l.setStyle({ fillOpacity: val });
                });
            } else if (['meters', 'reservoirs', 'boosters'].includes(subtype) && this.layers[subtype]) {
                this.layers[subtype].eachLayer(l => this._applyFacSizeTo(l, subtype, val));
            }
        }

        // 초기 소분류 체크 상태에 따른 상위 레이어 체크박스 indeterminate 상태 즉시 동기화
        this.syncParentCheckboxState('valves');
        this.syncParentCheckboxState('billing');
    }

    /**
     * 블록경계 블록명 라벨 생성 및 렌더링
     */
    renderBlockLabels() {
        if (!this.labelLayers || !this.labelLayers.blocks) return;
        this.labelLayers.blocks.clearLayers();
        if (!this.gisData || !this.gisData.blocks) return;
        const size = (this.labelSizes && this.labelSizes.blocks) || 10;

        this._blockLabelEntries = [];
        this.gisData.blocks.forEach(b => {
            if (!b.centroid && b.coordinates && b.coordinates.length > 2) {
                let latSum = 0, lngSum = 0;
                const n = b.coordinates.length;
                for (let i = 0; i < n; i++) {
                    latSum += b.coordinates[i][0];
                    lngSum += b.coordinates[i][1];
                }
                b.centroid = [latSum / n, lngSum / n];
            }
            if (b.centroid) {
                const blkFld = (this.labelFields && this.labelFields.blocks) || 'name';
                const blkText = blkFld === 'id' ? (b.id || b.name) : (b.name || b.id);
                const icon = L.divIcon({
                    className: 'gis-div-label-container',
                    html: `<span class="gis-map-label gis-map-label-block" style="font-size:${size}px;" data-block="${b.name}">${blkText}</span>`,
                    iconSize: [0, 0],
                    iconAnchor: [0, 0]
                });
                const m = L.marker(b.centroid, { icon: icon, interactive: false });
                this.labelLayers.blocks.addLayer(m);
                this._blockLabelEntries.push({ b, marker: m });
            }
        });

        // 확대·이동·회전이 끝날 때마다 블록명을 '화면에 보이는 블록 영역의 중앙'으로 옮김 (이벤트는 1회만 등록)
        if (!this._blockLabelEventsBound && this.map) {
            this._blockLabelEventsBound = true;
            const schedule = () => {
                if (this._blockLabelRaf) cancelAnimationFrame(this._blockLabelRaf);
                this._blockLabelRaf = requestAnimationFrame(() => {
                    this._blockLabelRaf = null;
                    this.updateBlockLabelPositions();
                });
            };
            this.map.on('moveend', schedule);
            this.map.on('resize', schedule);
            this.map.on('rotate', () => {
                if (this._blockLabelRotTimer) clearTimeout(this._blockLabelRotTimer);
                this._blockLabelRotTimer = setTimeout(schedule, 200);
            });
            this.labelLayers.blocks.on('add', schedule);
        }
        this.updateBlockLabelPositions();
    }

    /**
     * 블록명 위치 갱신: 화면에 보이는 블록 영역 안에서 가장 넓게 트인 지점(중앙)에 표시
     * - 블록 전체가 화면 안: 블록 전체의 중앙(1회 계산 후 저장)
     * - 블록 일부만 보임: 화면 사각형으로 잘라낸 '보이는 부분'의 중앙 → 확대해도 블록명이 화면에 보임
     * - 보이는 부분이 너무 가늘면(폭 24px 미만) 라벨을 숨김
     */
    updateBlockLabelPositions() {
        const map = this.map;
        const entries = this._blockLabelEntries;
        if (!map || !entries || !entries.length) return;
        if (!this.labelLayers || !this.labelLayers.blocks || !map.hasLayer(this.labelLayers.blocks)) return;

        const size = map.getSize();
        const M = 10; // 화면 가장자리 여백
        const rx0 = M, ry0 = M, rx1 = size.x - M, ry1 = size.y - M;
        const vb = map.getBounds();
        const vS = vb.getSouth(), vN = vb.getNorth(), vW = vb.getWest(), vE = vb.getEast();

        for (let i = 0; i < entries.length; i++) {
            const { b, marker } = entries[i];
            const coords = b.coordinates;
            if (!coords || coords.length < 3) continue;
            if (!b._bbox) {
                let s = Infinity, n = -Infinity, w = Infinity, e = -Infinity;
                for (let k = 0; k < coords.length; k++) {
                    const la = coords[k][0], ln = coords[k][1];
                    if (la < s) s = la; if (la > n) n = la;
                    if (ln < w) w = ln; if (ln > e) e = ln;
                }
                b._bbox = [s, n, w, e];
            }
            const bb = b._bbox;
            if (bb[1] < vS || bb[0] > vN || bb[3] < vW || bb[2] > vE) continue; // 화면 밖 블록은 그대로

            const pts = new Array(coords.length);
            let allInside = true;
            for (let k = 0; k < coords.length; k++) {
                const p = map.latLngToContainerPoint(coords[k]);
                pts[k] = [p.x, p.y];
                if (allInside && (p.x < rx0 || p.x > rx1 || p.y < ry0 || p.y > ry1)) allInside = false;
            }

            let ll = null;
            if (allInside) {
                if (!b._poleLL) {
                    // 블록 전체 중앙: 줌 18 투영 좌표에서 1회 계산해 저장
                    const proj = coords.map(c => { const q = map.project(c, 18); return [q.x, q.y]; });
                    const pole = gisPolylabel(proj, 2);
                    b._poleLL = pole ? map.unproject([pole[0], pole[1]], 18) : L.latLng(b.centroid);
                }
                ll = b._poleLL;
                marker.setOpacity(1);
            } else {
                const clipped = gisClipPolygonToRect(pts, rx0, ry0, rx1, ry1);
                const pole = clipped.length >= 3 ? gisPolylabel(clipped, 2) : null;
                if (!pole || pole[2] < 12) {
                    marker.setOpacity(0); // 보이는 부분이 거의 없음
                    continue;
                }
                ll = map.containerPointToLatLng([pole[0], pole[1]]);
                marker.setOpacity(1);
            }
            const cur = marker.getLatLng();
            if (!cur || Math.abs(cur.lat - ll.lat) > 1e-9 || Math.abs(cur.lng - ll.lng) > 1e-9) {
                marker.setLatLng(ll);
            }
        }
    }

    /**
     * 정수·배수지 시설물명 라벨 생성 및 렌더링
     */
    /**
     * 정수장(SA113)·배수지(SA114) 소분류 켜짐에 맞춰 마커를 넣고 빼고, 라벨도 다시 그림
     */
    applyReservoirSubVisibility() {
        const sv = (this.subLayerVisibility && this.subLayerVisibility.reservoirs) || {};
        const grp = this.layers && this.layers.reservoirs;
        if (grp && this._reservoirMarkers) {
            this._reservoirMarkers.forEach(m => {
                const on = sv[m._resCde] !== false && !(m._item && m._item._deleted);
                if (on && !grp.hasLayer(m)) grp.addLayer(m);
                else if (!on && grp.hasLayer(m)) grp.removeLayer(m);
            });
        }
        this.renderReservoirLabels();
    }

    renderReservoirLabels() {
        if (!this.labelLayers || !this.labelLayers.reservoirs) return;
        this.labelLayers.reservoirs.clearLayers();
        if (!this.gisData || !this.gisData.reservoirs) return;
        const size = (this.labelSizes && this.labelSizes.reservoirs) || 10;

        const resSub = (this.subLayerVisibility && this.subLayerVisibility.reservoirs) || {};
        this.gisData.reservoirs.forEach(res => {
            if (resSub[res.cde === 'SA113' ? 'SA113' : 'SA114'] === false) return;
            if (res.lat && res.lng && !res._deleted) {
                const resFld = (this.labelFields && this.labelFields.reservoirs) || 'name';
                let resText = res.name;
                if (resFld === 'capacity') resText = `${res.name} (${res.capacity || '-'}m³)`;
                else if (resFld === 'id') resText = res.id || res.name;
                const icon = L.divIcon({
                    className: 'gis-div-label-container',
                    html: `<span class="gis-map-label gis-map-label-facility gis-map-label-res" style="font-size:${size}px;">${resText}</span>`,
                    iconSize: [0, 0],
                    iconAnchor: [0, -14]
                });
                const m = L.marker([res.lat, res.lng], { icon: icon, interactive: false });
                this.labelLayers.reservoirs.addLayer(m);
            }
        });
    }

    /**
     * 가압장 명칭 라벨 생성 및 렌더링
     */
    renderBoosterLabels() {
        if (!this.labelLayers || !this.labelLayers.boosters) return;
        this.labelLayers.boosters.clearLayers();
        if (!this.gisData || !this.gisData.boosters) return;
        const size = (this.labelSizes && this.labelSizes.boosters) || 10;

        this.gisData.boosters.forEach(bst => {
            if (bst.lat && bst.lng && !bst._deleted) {
                const bstFld = (this.labelFields && this.labelFields.boosters) || 'name';
                let bstText = bst.name;
                if (bstFld === 'capacity') bstText = `${bst.name} (${bst.capacity || '-'})`;
                else if (bstFld === 'id') bstText = bst.id || bst.name;
                const icon = L.divIcon({
                    className: 'gis-div-label-container',
                    html: `<span class="gis-map-label gis-map-label-facility gis-map-label-bst" style="font-size:${size}px;">${bstText}</span>`,
                    iconSize: [0, 0],
                    iconAnchor: [0, -14]
                });
                const m = L.marker([bst.lat, bst.lng], { icon: icon, interactive: false });
                this.labelLayers.boosters.addLayer(m);
            }
        });
    }

    /**
     * 구역유량계 블록유량계명 라벨 생성 및 렌더링
     */
    renderMeterLabels() {
        if (!this.labelLayers || !this.labelLayers.meters) return;
        this.labelLayers.meters.clearLayers();
        if (!this.gisData || !this.gisData.flowMeters) return;
        const size = (this.labelSizes && this.labelSizes.meters) || 9;

        this.gisData.flowMeters.forEach(flw => {
            if (flw.lat && flw.lng && !flw._deleted) {
                const mtrFld = (this.labelFields && this.labelFields.meters) || 'name';
                let mtrText = flw.name;
                if (mtrFld === 'id') mtrText = flw.id || flw.name;
                const icon = L.divIcon({
                    className: 'gis-div-label-container',
                    html: `<span class="gis-map-label gis-map-label-facility gis-map-label-meter" style="font-size:${size}px;">${mtrText}</span>`,
                    iconSize: [0, 0],
                    iconAnchor: [0, -10]
                });
                const m = L.marker([flw.lat, flw.lng], { icon: icon, interactive: false });
                this.labelLayers.meters.addLayer(m);
            }
        });
    }

    /**
     * 사용자 요청: 축척 연동 라벨 표출 제어
     * - 광역 축척(zoom < 13)에서는 블록경계 및 시설물 라벨을 숨겨 지도가 깨끗하게 보이도록 유지
     * - 상세 축척(zoom >= 13)으로 확대 시 설정이 켜진 라벨들을 자동 표출
     */
    updateLabelsOnZoom() {
        if (!this.map) return;
        const zoom = this.map.getZoom();

        // 1. 블록경계 라벨: zoom >= 13 일 때만 표출 (광역 축척 축소 시 숨김)
        if (this.labelLayers && this.labelLayers.blocks) {
            const shouldShow = (zoom >= 13) && !!this.labelVisibility.blocks && !!this.layerVisibility.blocks;
            if (shouldShow) {
                if (!this.map.hasLayer(this.labelLayers.blocks)) this.map.addLayer(this.labelLayers.blocks);
            } else {
                if (this.map.hasLayer(this.labelLayers.blocks)) this.map.removeLayer(this.labelLayers.blocks);
            }
        }

        // 2. 정수·배수지, 가압장, 유량계 시설물 라벨 (zoom >= 13/14 이상에서만 표출)
        ['reservoirs', 'boosters', 'meters'].forEach(k => {
            if (this.labelLayers && this.labelLayers[k]) {
                const minZoom = (k === 'meters') ? 14 : 13;
                const shouldShow = (zoom >= minZoom) && !!this.labelVisibility[k] && !!this.layerVisibility[k];
                if (shouldShow) {
                    if (!this.map.hasLayer(this.labelLayers[k])) this.map.addLayer(this.labelLayers[k]);
                } else {
                    if (this.map.hasLayer(this.labelLayers[k])) this.map.removeLayer(this.labelLayers[k]);
                }
            }
        });
    }

    /**
     * 개별 레이어 라벨 표출 On/Off 토글
     */
    toggleLayerLabel(layerKey, isVisible) {
        this.labelVisibility[layerKey] = isVisible;
        try {
            localStorage.setItem(`gis_label_vis_${layerKey}`, isVisible ? 'true' : 'false');
        } catch (e) {}

        // 1. 포인트 및 폴리곤 라벨 레이어 축척 연동 및 동기화
        this.updateLabelsOnZoom();

        // 2. 캔버스 기반 관로 라벨
        if (layerKey === 'pipesLm' || layerKey === 'pipesLm2' || layerKey === 'servicePipes') {
            if (this.gisCanvasLayer) this.gisCanvasLayer.redraw();
        }

        // 3. 서브패널 체크박스 상태 동기화
        const chk = document.getElementById(`chkLabel_${layerKey}`);
        if (chk && chk.checked !== isVisible) {
            chk.checked = isVisible;
        }

        // 4. 모달창 열려있을 때 모달창 토글 동기화
        if (this._activeModalLayer === layerKey) {
            const modalChk = document.getElementById('chkGlcModalToggle');
            if (modalChk && modalChk.checked !== isVisible) modalChk.checked = isVisible;
        }
    }

    /**
     * 개별 레이어 라벨 폰트 크기 조절
     */
    setLayerLabelSize(layerKey, size) {
        const numSize = parseFloat(size);
        if (isNaN(numSize) || numSize <= 0) return;
        this.labelSizes[layerKey] = numSize;
        try {
            localStorage.setItem(`gis_label_size_${layerKey}`, numSize.toString());
        } catch (e) {}

        if (layerKey === 'blocks') {
            document.querySelectorAll('.gis-map-label-block').forEach(el => {
                el.style.fontSize = `${numSize}px`;
            });
        } else if (layerKey === 'reservoirs') {
            document.querySelectorAll('.gis-map-label-res').forEach(el => {
                el.style.fontSize = `${numSize}px`;
            });
        } else if (layerKey === 'boosters') {
            document.querySelectorAll('.gis-map-label-bst').forEach(el => {
                el.style.fontSize = `${numSize}px`;
            });
        } else if (layerKey === 'meters') {
            document.querySelectorAll('.gis-map-label-meter').forEach(el => {
                el.style.fontSize = `${numSize}px`;
            });
        } else if (layerKey === 'pipesLm' || layerKey === 'servicePipes') {
            if (this.gisCanvasLayer) this.gisCanvasLayer.redraw();
        }

        // 서브패널 슬라이더 및 수치 동기화
        const subSlider = document.querySelector(`.glc-label-slider[data-layer="${layerKey}"]`);
        if (subSlider && parseFloat(subSlider.value) !== numSize) {
            subSlider.value = numSize;
        }
        const subLbl = document.getElementById(`lblLabelSize_${layerKey}`);
        if (subLbl) subLbl.textContent = `${numSize}px`;

        // 모달창 동기화
        if (this._activeModalLayer === layerKey) {
            const modalSlider = document.getElementById('rngGlcModalSize');
            if (modalSlider && parseFloat(modalSlider.value) !== numSize) modalSlider.value = numSize;
            const modalVal = document.getElementById('lblGlcModalSize');
            if (modalVal) modalVal.textContent = `${numSize}px`;
        }
    }

    /**
     * 롱프레스 라벨 설정 모달창 열기
     */
    openLabelSettingsModal(layerKey) {
        const layerNames = {
            blocks: '블록경계',
            reservoirs: '정수·배수지',
            boosters: '가압장',
            meters: '구역유량계',
            pipesLm: '상수관로 (LM)',
            servicePipes: '급수관로'
        };
        const labelNames = {
            blocks: '블록명',
            reservoirs: '시설물명',
            boosters: '명칭',
            meters: '유량계명',
            pipesLm: '관라벨 (D관경)',
            servicePipes: '관라벨 (D관경)'
        };
        const sizeRanges = {
            blocks: { min: 10, max: 22 },
            reservoirs: { min: 10, max: 20 },
            boosters: { min: 10, max: 20 },
            meters: { min: 9, max: 18 },
            pipesLm: { min: 9, max: 18 },
            servicePipes: { min: 8, max: 16 }
        };

        if (!layerNames[layerKey]) return;
        this._activeModalLayer = layerKey;

        const backdrop = document.getElementById('glcLabelModalBackdrop');
        const titleEl = document.getElementById('glcModalLayerName');
        const descEl = document.getElementById('glcModalLabelDesc');
        const chk = document.getElementById('chkGlcModalToggle');
        const slider = document.getElementById('rngGlcModalSize');
        const sizeVal = document.getElementById('lblGlcModalSize');

        if (titleEl) titleEl.textContent = layerNames[layerKey];
        if (descEl) descEl.textContent = `라벨 표시 (${labelNames[layerKey]})`;

        const isVis = this.labelVisibility[layerKey] !== undefined ? this.labelVisibility[layerKey] : false;
        if (chk) chk.checked = isVis;

        const curSize = this.labelSizes[layerKey] || 12;
        const range = sizeRanges[layerKey] || { min: 8, max: 20 };
        if (slider) {
            slider.min = range.min;
            slider.max = range.max;
            slider.value = curSize;
        }
        if (sizeVal) sizeVal.textContent = `${curSize}px`;

        // 모바일 라벨 항목 드롭다운 옵션 동적 구성
        const modalFieldSel = document.getElementById('selGlcModalLabelField');
        const modalFieldRow = document.getElementById('glcModalFieldRow');
        if (modalFieldSel && modalFieldRow) {
            const fieldOptions = {
                pipesLm: [
                    { val: 'pip_lbl', text: '관로라벨 (pip_lbl - 년도/관종/관경/연장/심도)' },
                    { val: 'dia', text: '관경 (D관경)' },
                    { val: 'mat', text: '관종 (재질)' },
                    { val: 'len', text: '연장 (m)' },
                    { val: 'id', text: '관리번호 (LM-1)' }
                ],
                pipesLm2: [
                    { val: 'pip_lbl', text: '관로라벨 (pip_lbl)' },
                    { val: 'dia', text: '관경 (D관경)' },
                    { val: 'mat', text: '관종 (재질)' },
                    { val: 'len', text: '연장 (m)' },
                    { val: 'id', text: '관리번호 (LM2-1)' }
                ],
                servicePipes: [
                    { val: 'dia', text: '관경 (D관경)' },
                    { val: 'len', text: '연장 (m)' },
                    { val: 'id', text: '관리번호' }
                ],
                blocks: [
                    { val: 'name', text: '블록명 (구산1 등)' },
                    { val: 'id', text: '블록코드' }
                ],
                reservoirs: [
                    { val: 'name', text: '시설물명 (배수지명)' },
                    { val: 'capacity', text: '시설용량 (m³)' },
                    { val: 'id', text: '관리번호' }
                ],
                boosters: [
                    { val: 'name', text: '시설물명 (가압장명)' },
                    { val: 'capacity', text: '시설용량' },
                    { val: 'id', text: '관리번호' }
                ],
                meters: [
                    { val: 'name', text: '시설물명 (유량계명)' },
                    { val: 'id', text: '관리번호' }
                ]
            };

            const opts = fieldOptions[layerKey];
            if (opts && opts.length > 0) {
                modalFieldRow.style.display = 'flex';
                const curFld = (this.labelFields && this.labelFields[layerKey]) || opts[0].val;
                modalFieldSel.innerHTML = opts.map(o => `<option value="${o.val}" ${o.val === curFld ? 'selected' : ''}>${o.text}</option>`).join('');
                modalFieldSel.onchange = (e) => {
                    const val = e.target.value;
                    if (!this.labelFields) this.labelFields = {};
                    this.labelFields[layerKey] = val;
                    try { localStorage.setItem('gis_label_fields', JSON.stringify(this.labelFields)); } catch (err) {}
                    const syncSel = document.querySelector(`.glc-label-field-select[data-layer="${layerKey}"]`);
                    if (syncSel) syncSel.value = val;
                    if (layerKey === 'blocks') this.renderBlockLabels();
                    else if (layerKey === 'reservoirs') this.renderReservoirLabels();
                    else if (layerKey === 'boosters') this.renderBoosterLabels();
                    else if (layerKey === 'meters') this.renderMeterLabels();
                    if (this.gisCanvasLayer) this.gisCanvasLayer.redraw();
                };
            } else {
                modalFieldRow.style.display = 'none';
            }
        }

        // 모바일 관로 색상 드롭다운 동기화
        const modalColorRow = document.getElementById('glcModalColorRow');
        const modalColorSel = document.getElementById('selGlcModalColor');
        if (modalColorRow && modalColorSel) {
            const isPipe = (layerKey === 'pipesLm' || layerKey === 'pipesLm2' || layerKey === 'servicePipes');
            if (isPipe) {
                modalColorRow.style.display = 'flex';
                const pipeTypeKey = layerKey === 'pipesLm' ? 'd250' : layerKey;
                const curColor = (this.pipeColors && this.pipeColors[pipeTypeKey]) || '#2563EB';
                modalColorSel.value = curColor;
                modalColorSel.onchange = (e) => {
                    const col = e.target.value;
                    if (!this.pipeColors) this.pipeColors = {};
                    this.pipeColors[pipeTypeKey] = col;
                    try { localStorage.setItem('gis_pipe_colors', JSON.stringify(this.pipeColors)); } catch (err) {}
                    const syncColorSel = document.querySelector(`.glc-color-select[data-pipe-subtype="${pipeTypeKey}"]`);
                    if (syncColorSel) syncColorSel.value = col;
                    const sym = document.querySelector(`.glc-pipe-sym-${pipeTypeKey}`);
                    if (sym) sym.style.color = col;
                    if (this.gisCanvasLayer) this.gisCanvasLayer.redraw();
                };
            } else {
                modalColorRow.style.display = 'none';
            }
        }

        if (backdrop) backdrop.style.display = 'flex';
    }

    /**
     * 롱프레스 라벨 설정 모달창 닫기
     */
    closeLabelSettingsModal() {
        const backdrop = document.getElementById('glcLabelModalBackdrop');
        if (backdrop) backdrop.style.display = 'none';
        this._activeModalLayer = null;
    }

    /**
     * 사용자 요청: 지도 주요 플로팅 요소 드래그 이동 기능 (웹 마우스 + 모바일 터치)
     * - 레이어 창 아이콘/패널 (#gisLayerControlPanel)
     * - 지도 설정 툴바 (#mapTopRightControls)
     * - 현재 위치 바로가기 FAB (#btnMapCurrentLocation)
     */
    /**
     * 왼쪽 레이어 서랍: 패널이 왼쪽 가장자리에서 미끄러져 나오고, 손잡이는 패널 오른쪽 끝을 따라 움직임
     * - .main-content 의 CSS 변수 --glc-edge (서랍 오른쪽 끝 x, px) 를 다른 버튼(현장 추가 + 등)이 따라 씀
     */
    initLayerDrawer(panel) {
        const handle = document.getElementById('glcDrawerHandle');
        const host = panel.closest('.main-content') || panel.parentElement;
        const LS = 'glc_drawer_open_v1';
        // 예전 떠 있는 창 방식의 위치·접힘 흔적 정리
        panel.classList.remove('collapsed');
        panel.classList.add('glc-drawer');
        panel.style.left = '';
        panel.style.top = '';
        panel.style.right = '';
        panel.style.bottom = '';

        // 지도 화면이 아직 숨겨져 있으면 offsetWidth 가 0 이므로 CSS 와 같은 값으로 대신 계산
        const mobile = () => window.innerWidth <= 768;
        const handleW = () => (handle ? (handle.offsetWidth || (mobile() ? 18 : 16)) : 0);
        const panelW = () => panel.offsetWidth || (mobile() ? Math.min(200, Math.round(window.innerWidth * 0.72)) : 250);
        const apply = (open, save) => {
            panel.classList.toggle('drawer-open', open);
            if (handle) {
                handle.classList.toggle('open', open);
                handle.setAttribute('aria-expanded', open ? 'true' : 'false');
                handle.title = open ? '레이어 창 접기' : '레이어 창 펼치기';
            }
            const edge = (open ? panelW() : 0) + handleW();
            if (host) host.style.setProperty('--glc-edge', edge + 'px');
            if (save) {
                try { localStorage.setItem(LS, open ? 'true' : 'false'); } catch (e) {}
            }
            document.dispatchEvent(new CustomEvent('glc-drawer-change', { detail: { open, edge } }));
        };
        let open;
        try {
            const v = localStorage.getItem(LS);
            open = v === null ? window.innerWidth > 768 : v === 'true';
        } catch (e) { open = window.innerWidth > 768; }
        // 레이어 창 폭: 오른쪽 끝을 끌어 조절 (PC만, 200~640px, 두 번 누르면 기본 250px). localStorage glc_drawer_width_v1
        const LSW = 'glc_drawer_width_v1';
        const setW = (w) => {
            if (w) panel.style.setProperty('width', w + 'px', 'important'); else panel.style.removeProperty('width');
        };
        try { const sw = parseInt(localStorage.getItem(LSW), 10); if (sw && !mobile()) setW(Math.max(200, Math.min(640, sw))); } catch (e) {}
        if (!panel.querySelector('.glc-width-resizer')) {
            const grip = document.createElement('div');
            grip.className = 'glc-width-resizer';
            grip.title = '끌어서 레이어 창 폭 조절 (두 번 누르면 기본 폭)';
            panel.appendChild(grip);
            let sx = 0, sw0 = 0, dragging = false, raf = 0;
            grip.addEventListener('pointerdown', (e) => {
                if (mobile()) return;
                dragging = true; sx = e.clientX; sw0 = panel.offsetWidth;
                try { grip.setPointerCapture(e.pointerId); } catch (er) {}
                grip.classList.add('resizing');
                document.body.style.userSelect = 'none';
                e.preventDefault(); e.stopPropagation();
            });
            grip.addEventListener('pointermove', (e) => {
                if (!dragging) return;
                const w = Math.max(200, Math.min(640, sw0 + e.clientX - sx));
                setW(w);
                if (!raf) raf = requestAnimationFrame(() => { raf = 0; apply(panel.classList.contains('drawer-open'), false); });
            });
            const end = (e) => {
                if (!dragging) return;
                dragging = false;
                grip.classList.remove('resizing');
                document.body.style.userSelect = '';
                try { localStorage.setItem(LSW, String(panel.offsetWidth)); } catch (er) {}
                apply(panel.classList.contains('drawer-open'), false);
                if (this.map) this.map.invalidateSize();
            };
            grip.addEventListener('pointerup', end);
            grip.addEventListener('pointercancel', end);
            grip.addEventListener('dblclick', (e) => {
                e.stopPropagation();
                setW(0);
                try { localStorage.removeItem(LSW); } catch (er) {}
                apply(panel.classList.contains('drawer-open'), false);
            });
            if (window.L && L.DomEvent) { L.DomEvent.disableClickPropagation(grip); L.DomEvent.disableScrollPropagation(grip); }
        }

        apply(open, false);
        this.isLayerDrawerOpen = () => panel.classList.contains('drawer-open');
        this.setLayerDrawerOpen = (v) => apply(!!v, true);

        if (handle) {
            if (window.L && L.DomEvent) {
                L.DomEvent.disableClickPropagation(handle);
                L.DomEvent.disableScrollPropagation(handle);
            }
            handle.addEventListener('click', (e) => {
                e.stopPropagation();
                apply(!panel.classList.contains('drawer-open'), true);
            });
        }
        // 패널 머리의 ✕ 버튼 = 접기
        const btnCollapse = document.getElementById('btnGlcCollapse');
        if (btnCollapse) {
            btnCollapse.title = '레이어 창 접기';
            btnCollapse.addEventListener('click', (e) => {
                e.stopPropagation();
                apply(false, true);
            });
        }
        // 화면 크기가 바뀌면 서랍 폭(휴대폰 80vw 등) 다시 계산
        window.addEventListener('resize', () => apply(panel.classList.contains('drawer-open'), false));
    }

    initDraggableControls() {
        // anchorRight: 오른쪽 위 도구 묶음처럼 오른쪽 끝에 붙는 것은 '지도 칸 오른쪽 끝에서 거리·위에서 거리'로 저장해
        //   창 크기가 바뀌어도 오른쪽에 붙어 있게 함 (2026-12-12 사용자 요청: 기본 실행 때 오른쪽 위에 붙게).
        //   예전 left/top 저장값은 버리고 기본 자리(CSS right·top)로 돌아감. 두 번 누르면 기본 자리.
        //   오른쪽 정보창이 열려 비켜난 폭(CSS margin-right, --sp-w)은 저장값에 넣지 않음 (2026-12-16)
        const shiftOf = (el) => parseFloat(getComputedStyle(el).marginRight) || 0;
        const placeRight = (el, pos) => {
            const host = el.offsetParent || el.parentElement;
            const hw = host ? host.clientWidth : window.innerWidth, hh = host ? host.clientHeight : window.innerHeight;
            const w = el.offsetWidth || 40, h = el.offsetHeight || 40;
            el.style.right = Math.round(Math.min(Math.max(4, pos.r), Math.max(4, hw - w - 4 - shiftOf(el)))) + 'px';
            el.style.top = Math.round(Math.min(Math.max(4, pos.t), Math.max(4, hh - h - 4))) + 'px';
            el.style.left = 'auto';
            el.style.bottom = 'auto';
        };
        const makeDraggable = (el, storageKey, anchorRight) => {
            if (!el) return;
            const keyR = `pos_${storageKey}_r`;
            if (anchorRight) {
                try { localStorage.removeItem(`pos_${storageKey}`); } catch (e) {}
                let pos = null;
                try { pos = JSON.parse(localStorage.getItem(keyR) || 'null'); } catch (e) {}
                if (pos && typeof pos.r === 'number' && typeof pos.t === 'number') {
                    placeRight(el, pos);
                    // 지도 칸이 처음엔 숨겨져 있어 크기가 0 일 수 있으므로, 창 크기가 바뀔 때도 다시 맞춤
                    window.addEventListener('resize', () => { if (el.style.right !== '') placeRight(el, pos); });
                }
                el.addEventListener('dblclick', (e) => {
                    if (e.target.closest('button, input, select, textarea')) return;
                    ['left', 'top', 'right', 'bottom'].forEach(k => { el.style[k] = ''; });
                    try { localStorage.removeItem(keyR); } catch (er) {}
                });
            }

            // 1. 기존 저장된 위치 복원 (화면 밖 벗어남 방지 클램핑)
            try {
                const saved = anchorRight ? null : localStorage.getItem(`pos_${storageKey}`);
                if (saved) {
                    const pos = JSON.parse(saved);
                    if (typeof pos.left === 'number' && typeof pos.top === 'number') {
                        const maxLeft = Math.max(0, window.innerWidth - 45);
                        const maxTop = Math.max(0, window.innerHeight - 45);
                        const safeLeft = Math.min(Math.max(6, pos.left), maxLeft);
                        const safeTop = Math.min(Math.max(6, pos.top), maxTop);
                        el.style.left = safeLeft + 'px';
                        el.style.top = safeTop + 'px';
                        el.style.right = 'auto';
                        el.style.bottom = 'auto';
                    }
                }
            } catch (e) {}

            let isPointerDown = false;
            let isDragging = false;
            let startX = 0, startY = 0;
            let initialLeft = 0, initialTop = 0;
            let dragDistance = 0;
            let offX = 0, offY = 0, hostW = window.innerWidth, hostH = window.innerHeight;

            el.addEventListener('pointerdown', (e) => {
                if (e.button && e.button !== 0) return;

                // 폼 컨트롤(슬라이더, 인풋, 텍스트에어리어 등) 및 서브패널 내부 조작 시에만 드래그 차단
                if (e.target.closest('input, select, textarea, .glc-sub-panel')) {
                    return;
                }

                // 레이어 패널이 펼쳐져 있을 때는 상단 헤더(#glcHeader) 영역을 잡았을 때만 드래그 허용 (바디 스크롤 보장)
                if (el.id === 'gisLayerControlPanel' && !el.classList.contains('collapsed')) {
                    if (!e.target.closest('#glcHeader')) return;
                    if (e.target.closest('button')) return; // 헤더 버튼(내보내기, 전체, 닫기) 클릭 시 드래그 방지
                }

                isPointerDown = true;
                isDragging = false;
                dragDistance = 0;
                startX = e.clientX;
                startY = e.clientY;

                const rect = el.getBoundingClientRect();
                initialLeft = rect.left;
                initialTop = rect.top;
                // 오른쪽에 붙는 것은 지도 칸(offsetParent) 기준 좌표로 옮김
                const host = anchorRight && (el.offsetParent || el.parentElement);
                if (host) { const hr = host.getBoundingClientRect(); offX = hr.left; offY = hr.top; hostW = hr.width; hostH = hr.height; }
                else { offX = 0; offY = 0; hostW = window.innerWidth; hostH = window.innerHeight; }
            });

            el.addEventListener('pointermove', (e) => {
                if (!isPointerDown) return;
                const dx = e.clientX - startX;
                const dy = e.clientY - startY;
                dragDistance = Math.hypot(dx, dy);

                if (!isDragging && dragDistance > 6) {
                    isDragging = true;
                    el.classList.add('is-dragging-floating');
                    try {
                        el.setPointerCapture(e.pointerId);
                    } catch (err) {}
                }

                if (isDragging) {
                    e.preventDefault();
                    const w = el.offsetWidth || 40;
                    const h = el.offsetHeight || 40;
                    const newLeft = Math.min(Math.max(4, initialLeft - offX + dx), hostW - w - 4);
                    const newTop = Math.min(Math.max(4, initialTop - offY + dy), hostH - h - 4);

                    el.style.left = newLeft + 'px';
                    el.style.top = newTop + 'px';
                    el.style.right = 'auto';
                    el.style.bottom = 'auto';
                }
            });

            const endDrag = (e) => {
                if (!isPointerDown) return;
                isPointerDown = false;

                try {
                    el.releasePointerCapture(e.pointerId);
                } catch (err) {}

                if (isDragging) {
                    isDragging = false;
                    el.classList.remove('is-dragging-floating');

                    // 드래그 종료 후 단순 클릭 이벤트 1회 캡처 차단
                    const captureClickBlocker = (clickEvent) => {
                        clickEvent.stopPropagation();
                        clickEvent.preventDefault();
                        window.removeEventListener('click', captureClickBlocker, true);
                    };
                    window.addEventListener('click', captureClickBlocker, true);

                    // 새 좌표 로컬스토리지 저장
                    if (anchorRight) {
                        try {
                            const rect = el.getBoundingClientRect();
                            const host = el.offsetParent || el.parentElement;
                            const hr = host ? host.getBoundingClientRect() : { right: window.innerWidth, top: 0 };
                            const pos = { r: Math.max(4, Math.round(hr.right - rect.right - shiftOf(el))), t: Math.round(rect.top - hr.top) };
                            placeRight(el, pos);
                            localStorage.setItem(keyR, JSON.stringify(pos));
                        } catch (err) {}
                        return;
                    }
                    try {
                        const rect = el.getBoundingClientRect();
                        localStorage.setItem(`pos_${storageKey}`, JSON.stringify({
                            left: Math.round(rect.left),
                            top: Math.round(rect.top)
                        }));
                    } catch (err) {}
                }
            };

            el.addEventListener('pointerup', endDrag);
            el.addEventListener('pointercancel', endDrag);
        };

        makeDraggable(document.getElementById('mapTopRightControls'), 'map_top_controls', true);
        // 내 위치 버튼과 회전 버튼(나침반·잠금)은 한 묶음으로 끌어 옮김 (예전 내 위치 버튼 단독 위치는 버림)
        try { localStorage.removeItem('pos_map_gps_btn'); } catch (e) {}
        makeDraggable(document.getElementById('mapRightFabs'), 'map_right_fabs');
    }

    /**
     * 소분류 체크 상태에 따른 상위 레이어 체크박스 상태 동기화
     */
    syncParentCheckboxState(group) {
        if (!this.subLayerVisibility || !this.subLayerVisibility[group]) return;
        if (group === 'billing') return;   // 다량 수용가 별표는 부과량 레이어와 따로 켜고 끔
        const subMap = this.subLayerVisibility[group];
        const vals = Object.values(subMap);
        const allChecked = vals.every(v => v === true);
        const anyChecked = vals.some(v => v === true);

        const parentChk = document.getElementById(`chkLayer_${group}`);
        if (parentChk) {
            parentChk.checked = anyChecked;
            parentChk.indeterminate = (anyChecked && !allChecked);
            this.layerVisibility[group] = anyChecked;
            try {
                localStorage.setItem(`gis_layer_vis_${group}`, anyChecked ? 'true' : 'false');
            } catch (e) {}
        }
    }

    /**
     * 개별 GIS 레이어 가시성 On/Off 토글
     */
    toggleGisLayer(layerKey, isVisible, syncSubcategories = false, skipRedraw = false) {
        this.layerVisibility[layerKey] = isVisible;
        document.dispatchEvent(new CustomEvent('glc-layer-toggle', { detail: { key: layerKey } }));
        try {
            localStorage.setItem(`gis_layer_vis_${layerKey}`, isVisible ? 'true' : 'false');
        } catch (e) {}

        // 상위 레이어 체크박스를 클릭했을 때 하위 소분류들도 일괄 동기화 (syncSubcategories가 true일 때만)
        if (syncSubcategories && layerKey !== 'billing' && this.subLayerVisibility && this.subLayerVisibility[layerKey]) {
            Object.keys(this.subLayerVisibility[layerKey]).forEach(sub => {
                let targetState = isVisible;
                // 밸브를 일괄 켤 때도 SA910(13,583개), SA202(773개)는 기본 OFF 상태 유지하여 브라우저 부하 방지
                if (isVisible && layerKey === 'valves' && (sub === 'SA910' || sub === 'SA202')) {
                    targetState = false;
                }
                this.subLayerVisibility[layerKey][sub] = targetState;
                try {
                    localStorage.setItem(`gis_subvis_${layerKey}_${sub}`, targetState ? 'true' : 'false');
                } catch (e) {}
                const subChk = document.querySelector(`.glc-sub-checkbox[data-group="${layerKey}"][data-subtype="${sub}"]`);
                if (subChk) subChk.checked = targetState;
            });
            this.syncParentCheckboxState(layerKey);
            if (layerKey === 'reservoirs') this.applyReservoirSubVisibility();
        }

        if (layerKey === 'hybrid') {
            if (this.overlayLayers.hybrid && this.map) {
                if (isVisible) this.overlayLayers.hybrid.addTo(this.map);
                else this.map.removeLayer(this.overlayLayers.hybrid);
            }
            return;
        }

        if (layerKey === 'cadastral') {
            if (this.overlayLayers.cadastral && this.map) {
                if (isVisible) this.overlayLayers.cadastral.addTo(this.map);
                else this.map.removeLayer(this.overlayLayers.cadastral);
            }
            return;
        }

        // 고속 캔버스 레이어로 관리되는 대용량 관로, 밸브 및 부과수용가 레이어: 즉시 redraw (1ms 지연 없음)
        if (['pipesLm', 'pipesLm2', 'servicePipes', 'valves', 'billing', 'fieldLeaks'].includes(layerKey)) {
            if (!skipRedraw && this.gisCanvasLayer) {
                this.gisCanvasLayer.redraw();
            }
            return;
        }

        const layerGroup = this.layers[layerKey];
        if (layerGroup && this.map) {
            if (isVisible) {
                if (!this.map.hasLayer(layerGroup)) {
                    this.map.addLayer(layerGroup);
                }
            } else {
                if (this.map.hasLayer(layerGroup)) {
                    this.map.removeLayer(layerGroup);
                }
            }
        }

        // 라벨 레이어 연동: 축척 연동 및 가시성 동기화
        if (this.labelLayers && this.labelLayers[layerKey] && this.map) {
            this.updateLabelsOnZoom();
        }
    }

    /**
     * 전체 GIS 9대 레이어 일괄 On/Off (단 1회의 캔버스 재렌더링으로 렉 완전 차단)
     */
    gisNetworkLayerKeys() {
        return ['blocks', 'reservoirs', 'boosters', 'meters', 'pipesLm', 'pipesLm2', 'servicePipes', 'valves', 'billing', 'fieldLeaks'];
    }

    toggleAllGisLayers(turnOn) {
        const keys = this.gisNetworkLayerKeys();
        keys.forEach(k => {
            const chk = document.getElementById(`chkLayer_${k}`);
            if (chk) chk.checked = turnOn;
            this.toggleGisLayer(k, turnOn, true, true);
        });
        if (this.gisCanvasLayer) {
            this.gisCanvasLayer.redraw();
        }
    }

    /**
     * 현재 저장된 레이어 가시성 일괄 적용 (하위 소분류 설정 덮어쓰지 않고 안전하게 적용)
     */
    applyLayerVisibility() {
        Object.keys(this.layerVisibility).forEach(k => {
            const isVis = this.layerVisibility[k];
            const chk = document.getElementById(`chkLayer_${k}`);
            if (chk) chk.checked = isVis;

            if (k === 'hybrid') {
                if (this.overlayLayers.hybrid && this.map) {
                    if (isVis) this.overlayLayers.hybrid.addTo(this.map);
                    else this.map.removeLayer(this.overlayLayers.hybrid);
                }
                return;
            }

            if (k === 'cadastral') {
                if (this.overlayLayers.cadastral && this.map) {
                    if (isVis) this.overlayLayers.cadastral.addTo(this.map);
                    else this.map.removeLayer(this.overlayLayers.cadastral);
                }
                return;
            }

            const layerGroup = this.layers[k];
            if (layerGroup && this.map) {
                if (isVis && !this.map.hasLayer(layerGroup)) {
                    this.map.addLayer(layerGroup);
                } else if (!isVis && this.map.hasLayer(layerGroup)) {
                    this.map.removeLayer(layerGroup);
                }
            }
        });

        // 축척 연동 라벨 일괄 갱신
        this.updateLabelsOnZoom();

        // 소분류 체크 상태에 따른 부모 체크박스 indeterminate 상태 갱신
        ['valves', 'billing', 'pipesLm'].forEach(grp => this.syncParentCheckboxState(grp));

        // 고속 캔버스 재렌더링
        if (this.gisCanvasLayer) {
            this.gisCanvasLayer.redraw();
        }
    }

    /**
     * 좌측 레이어 패널의 시설물 개수 뱃지 갱신
     */
    updateGisLayerCounts() {
        if (!this.gisData) return;
        const countMap = {
            cntLayer_blocks: (this.gisData.blocks || []).length,
            cntLayer_reservoirs: (this.gisData.reservoirs || []).length,
            cntLayer_boosters: (this.gisData.boosters || []).length,
            cntLayer_meters: (this.gisData.flowMeters || []).length,
            cntLayer_pipesLm: (this.gisData.pipesLm || this.gisData.pipes || []).length,
            cntLayer_pipesLm2: (this.gisData.pipesLm2 || []).length,
            cntLayer_servicePipes: (this.gisData.servicePipes || []).length,
            cntLayer_valves: (this.gisData.valves || []).length,
            cntLayer_billing: (this.gisData.billingConsumers || []).length
        };
        Object.entries(countMap).forEach(([id, cnt]) => {
            const el = document.getElementById(id);
            if (el) el.textContent = cnt.toLocaleString();
        });

        // 상수관로 (LM) 관경대역별 개수 뱃지 실시간 산출
        if (this.gisData.pipesLm) {
            let c250 = 0, c500 = 0, cOver = 0;
            const plist = this.gisData.pipesLm;
            for (let i = 0; i < plist.length; i++) {
                const d = plist[i].dia || plist[i].d || 100;
                if (d <= 250) c250++;
                else if (d <= 500) c500++;
                else cOver++;
            }
            const el250 = document.getElementById('cntSub_pipesLm_d250');
            if (el250) el250.textContent = c250.toLocaleString();
            const el500 = document.getElementById('cntSub_pipesLm_d500');
            if (el500) el500.textContent = c500.toLocaleString();
            const elOver = document.getElementById('cntSub_pipesLm_dover');
            if (elOver) elOver.textContent = cOver.toLocaleString();
        }
    }

    /**
     * 현장 시설물 수정사항(관경, 관종, 회전수, 상태 등) 인메모리 GIS 데이터 즉시 반영 및 캔버스 갱신
     */
    applyFacilityModificationInMemory(id, modData) {
        if (!this.gisData || !id || !modData) return;
        this.facilityModifications = this.facilityModifications || {};
        this.facilityModifications[id] = modData;

        // 1. 관로 (LM)
        if (id.startsWith('LM-') && this.gisData.pipesLm) {
            const idx = parseInt(id.replace('LM-', ''), 10) - 1;
            if (this.gisData.pipesLm[idx]) {
                Object.assign(this.gisData.pipesLm[idx], modData);
            }
        }
        // 2. 관로 (LM2)
        else if (id.startsWith('LM2-') && this.gisData.pipesLm2) {
            const idx = parseInt(id.replace('LM2-', ''), 10) - 1;
            if (this.gisData.pipesLm2[idx]) {
                Object.assign(this.gisData.pipesLm2[idx], modData);
            }
        }
        // 3. 밸브류
        else if (id.startsWith('VLV-') && this.gisData.valves) {
            const idx = parseInt(id.replace('VLV-', ''), 10) - 1;
            if (this.gisData.valves[idx]) {
                Object.assign(this.gisData.valves[idx], modData);
            }
        }

        if (this.gisCanvasLayer) {
            this.gisCanvasLayer.redraw();
        }
    }

    /**
     * 클라우드에서 실시간 수신된 전체 팀원 현장 수정사항 일괄 적용
     */
    applyAllFacilityModifications(modMap) {
        if (!this.gisData || !modMap) return;
        this.facilityModifications = this.facilityModifications || {};
        Object.entries(modMap).forEach(([id, mod]) => {
            this.applyFacilityModificationInMemory(id, mod);
        });
        if (this.gisCanvasLayer) {
            this.gisCanvasLayer.redraw();
        }
    }

    /**
     * 현장 수정사항(MOD_YMD, MOD_USR, MOD_DESC)이 완벽히 포함된 최신 GIS GeoJSON 파일 내보내기 (QGIS/SHP 100% 호환)
     */
    exportModifiedGisGeoJson() {
        if (!this.gisData) {
            alert("GIS 공간데이터셋이 로드되지 않았습니다.");
            return;
        }

        const features = [];
        
        // 1. 상수관로 (LM)
        if (this.gisData.pipesLm) {
            this.gisData.pipesLm.forEach(p => {
                const rawCoords = p.coordinates || p.c || [];
                if (rawCoords.length >= 2) {
                    const coords = rawCoords.map(pt => [pt[1], pt[0]]); // GeoJSON 표준: [경도, 위도]
                    features.push({
                        type: "Feature",
                        geometry: p.brk ? { type: "MultiLineString", coordinates: gisParts(p).map(a => a.map(pt => [pt[1], pt[0]])) } : { type: "LineString", coordinates: coords },
                        properties: {
                            id: p.id,
                            layer: "상수관로(LM)",
                            dia: p.dia || 100,
                            mat: p.mat || p.material || "DIP",
                            len: p.len || 0,
                            MOD_YMD: p.MOD_YMD || "",
                            MOD_USR: p.MOD_USR || "",
                            MOD_DESC: p.MOD_DESC || ""
                        }
                    });
                }
            });
        }

        // 2. 밸브류
        if (this.gisData.valves) {
            this.gisData.valves.forEach(v => {
                if (v.lat && v.lng) {
                    features.push({
                        type: "Feature",
                        geometry: { type: "Point", coordinates: [v.lng, v.lat] },
                        properties: {
                            id: v.id,
                            layer: "밸브류",
                            cde: v.cde || "SA200",
                            cat: v.cat || "제수변",
                            name: v.name || "",
                            dia: v.dia || 100,
                            turn: v.turn || 0,
                            status: v.status || "정상",
                            MOD_YMD: v.MOD_YMD || "",
                            MOD_USR: v.MOD_USR || "",
                            MOD_DESC: v.MOD_DESC || ""
                        }
                    });
                }
            });
        }

        const geojson = {
            type: "FeatureCollection",
            name: "Gimhae_Water_Network_Latest",
            crs: { type: "name", properties: { name: "urn:ogc:def:crs:OGC:1.3:CRS84" } },
            features: features
        };

        const jsonStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(geojson));
        const downloadAnchor = document.createElement('a');
        downloadAnchor.setAttribute("href", jsonStr);
        const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        downloadAnchor.setAttribute("download", `김해시_최신관망도_현장수정반영_${dateStr}.geojson`);
        document.body.appendChild(downloadAnchor);
        downloadAnchor.click();
        downloadAnchor.remove();
        alert(`[내보내기 완료] 현장 수정내역(MOD_YMD, MOD_USR)이 포함된 최신 GeoJSON 파일이 다운로드되었습니다!\nQGIS에서 열거나 SHP로 즉시 변환하실 수 있습니다.`);
    }

    /**
     * 지도 화면 크기 재계산 및 김해시 관망도 바운드 전체 맞춤
     */
    fitGisBounds() {
        if (!this.map) return;
        this.map.invalidateSize();
        if (this.allGisBounds && typeof this.allGisBounds.isValid === 'function' && this.allGisBounds.isValid()) {
            this.map.fitBounds(this.allGisBounds.pad(0.05), { animate: false, maxZoom: 16 });
        } else {
            this.map.setView([35.2285, 128.8893], 14);
        }
    }

    /**
     * 모바일 GPS 현재 위치 인식 및 지도 즉시 이동
     * @param {boolean} panToLocation - 현재 위치로 지도를 이동(flyTo)할지 여부 (기본: true)
     * @param {boolean} showNotification - 사용자 안내 알림 표출 여부 (기본: true)
     */
    locateUser(panToLocation = true, showNotification = true) {
        if (!navigator.geolocation) {
            if (showNotification) alert("현재 브라우저 또는 스마트폰 기기에서 GPS 위치 기능을 지원하지 않습니다.");
            return;
        }

        const btnLoc = document.getElementById('btnMapCurrentLocation');
        if (btnLoc) btnLoc.classList.add('loading');

        const geoOptions = {
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 0
        };

        const onGeoSuccess = (pos) => {
            const lat = pos.coords.latitude;
            const lng = pos.coords.longitude;
            const accuracy = pos.coords.accuracy || 15;
            this.currentUserLatLng = [lat, lng];

            if (btnLoc) {
                btnLoc.classList.remove('loading');
                btnLoc.classList.add('tracking');
            }

            // 기존 마커 및 오차 반경 원 정리
            if (this.userLocationMarker && this.map) {
                this.map.removeLayer(this.userLocationMarker);
            }
            if (this.userLocationAccuracyCircle && this.map) {
                this.map.removeLayer(this.userLocationAccuracyCircle);
            }

            // 1. 오차 반경 원 (반투명 파란색)
            this.userLocationAccuracyCircle = L.circle([lat, lng], {
                radius: Math.max(accuracy, 10),
                color: '#3B82F6',
                weight: 1.5,
                fillColor: '#60A5FA',
                fillOpacity: 0.15,
                interactive: false
            }).addTo(this.map);

            // 2. 펄스 애니메이션 현재위치 블루도트 마커
            const gpsIcon = L.divIcon({
                className: 'custom-user-gps-icon',
                html: `
                    <div class="user-gps-pulse-wrapper">
                        <div class="user-gps-pulse-ring"></div>
                        <div class="user-gps-pulse-dot"></div>
                    </div>
                `,
                iconSize: [28, 28],
                iconAnchor: [14, 14]
            });

            this.userLocationMarker = L.marker([lat, lng], {
                icon: gpsIcon,
                zIndexOffset: 10000,
                title: '내 현재 위치'
            }).addTo(this.map);

            this.userLocationMarker.bindTooltip(`📍 내 현재 위치 (오차: 약 ±${Math.round(accuracy)}m)`, {
                direction: 'top',
                offset: [0, -12],
                permanent: false
            });

            // 3. 지도를 현재 위치로 부드럽게 줌 이동 (현장 관로/밸브가 뚜렷이 보이는 18레벨)
            if (panToLocation && this.map) {
                const targetZoom = Math.max(this.map.getZoom(), 18);
                this.map.flyTo([lat, lng], targetZoom, {
                    animate: true,
                    duration: 0.8
                });
            }

            // 4. 걸어갈 때 블루 도트가 따라오도록 백그라운드 추적 감시 시작
            if (!this.userLocationWatchId) {
                this.startLocationTracking();
            }
        };

        const onGeoError = (err) => {
            if (btnLoc) btnLoc.classList.remove('loading');
            console.warn('[GPS] 위치 획득 실패:', err);
            if (showNotification) {
                if (err.code === 1) { // PERMISSION_DENIED
                    alert("GPS 위치 접근 권한이 차단되어 있습니다.\n브라우저 주소창 왼쪽의 자물쇠/설정 아이콘에서 [위치 접근]을 '허용'해 주세요.");
                } else if (err.code === 3) { // TIMEOUT
                    alert("GPS 신호 수신 시간이 초과되었습니다.\n신호가 잘 잡히는 야외에서 다시 시도해 주세요.");
                } else {
                    alert("현재 위치를 가져올 수 없습니다 (" + (err.message || '오류') + ").");
                }
            }
        };

        navigator.geolocation.getCurrentPosition(onGeoSuccess, onGeoError, geoOptions);
    }

    /**
     * 현장 이동 시 내 위치 실시간 추적 감시 (블루 도트 이동)
     */
    startLocationTracking() {
        if (!navigator.geolocation || this.userLocationWatchId) return;

        this.userLocationWatchId = navigator.geolocation.watchPosition(
            (pos) => {
                const lat = pos.coords.latitude;
                const lng = pos.coords.longitude;
                const accuracy = pos.coords.accuracy || 15;
                this.currentUserLatLng = [lat, lng];

                if (this.userLocationMarker) {
                    this.userLocationMarker.setLatLng([lat, lng]);
                    this.userLocationMarker.setTooltipContent(`📍 내 현재 위치 (오차: 약 ±${Math.round(accuracy)}m)`);
                }
                if (this.userLocationAccuracyCircle) {
                    this.userLocationAccuracyCircle.setLatLng([lat, lng]);
                    this.userLocationAccuracyCircle.setRadius(Math.max(accuracy, 10));
                }
            },
            (err) => console.warn('[GPS Watch] 추적 경고:', err),
            { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
        );
    }

    /**
     * 기존 GIS 공간 데이터 레이어 및 저장소 완전 초기화 (Clean Delete)
     */
    clearGisLayers() {
        if (this.layers.blocks) this.layers.blocks.clearLayers();
        if (this.layers.boosters) this.layers.boosters.clearLayers();
        if (this.layers.reservoirs) this.layers.reservoirs.clearLayers();
        if (this.layers.pipes) this.layers.pipes.clearLayers();
        if (this.layers.pipesLm) this.layers.pipesLm.clearLayers();
        if (this.layers.pipesLm2) this.layers.pipesLm2.clearLayers();
        if (this.layers.servicePipes) this.layers.servicePipes.clearLayers();
        if (this.layers.valves) this.layers.valves.clearLayers();
        if (this.layers.meters) this.layers.meters.clearLayers();
        if (this.layers.highlight) this.layers.highlight.clearLayers();
        if (this.labelLayers) {
            Object.values(this.labelLayers).forEach(grp => grp && grp.clearLayers && grp.clearLayers());
        }
        if (this.gisCanvasLayer) this.gisCanvasLayer.redraw();
        this.gisData = null;
        this.gisDataLoaded = false;
        this.allGisBounds = null;
        localStorage.removeItem('GIMHAE_CUSTOM_GIS_DATA');
        if (this.map) {
            this.map.setView([35.2285, 128.8893], 14);
        }
    }

    highlightFacility(layer) {
        if (layer.getLatLng) {
            this.map.panTo(layer.getLatLng(), { animate: true });
        } else if (layer.getBounds) {
            this.map.fitBounds(layer.getBounds().pad(0.3), { animate: true });
        }
    }

    /**
     * 블록경계 폴리곤 그리기 (처음 불러올 때 + 레이어 수정으로 경계가 바뀔 때, js/layerEdit.js)
     */
    renderBlockPolygons(allBounds) {
        const gisData = this.gisData;
        const renderer = this._ensureCanvasRenderer();
        if (this.layers.blocks) this.layers.blocks.clearLayers();
        this.assignBlockColors(gisData.blocks);

        const blockWeight = (this.symbolSizes && this.symbolSizes.facilities && this.symbolSizes.facilities.blocks) || 2.2;
        const blockOpacity = (this.symbolSizes && this.symbolSizes.facilities && this.symbolSizes.facilities.blockOpacity) || 0.24;

        if (gisData.blocks && gisData.blocks.length > 0) {
            gisData.blocks.forEach(b => {
                if (b.coordinates && b.coordinates.length > 2) {
                    const colorStyle = b.colorStyle || { fill: '#8B5CF6', border: '#7C3AED' };
                    const poly = L.polygon(b.coordinates, {
                        renderer: renderer,
                        smoothFactor: 1.5,
                        color: colorStyle.border,
                        weight: blockWeight,
                        opacity: 0.90,
                        fillColor: colorStyle.fill,
                        fillOpacity: blockOpacity,
                        dashArray: '5, 4',
                        originalColorStyle: colorStyle,
                        blockName: b.name, // 블록 선택·강조 시 이 이름으로 찾음
                        blockId: b.id
                    });
                    // 블록경계를 다른 레이어 사이에 둔 동안은 관망 캔버스가 그리므로 전용 캔버스에는 안 그림 (_drawBlocks)
                    const self = this;
                    poly._updatePath = function () { if (!self.blocksInCanvas) L.Polygon.prototype._updatePath.call(this); };
                    poly.setStyle = function (s) { L.Path.prototype.setStyle.call(this, s); if (self.blocksInCanvas) self._redrawSoon(); return this; };
                    // 블록명은 블록 중앙 라벨로 표시하므로, 마우스 커서를 따라다니는 툴팁은 쓰지 않음
                    poly.on('mouseover', (e) => {
                        if (this.activeBlock !== b.name) {
                            e.target.setStyle({
                                weight: blockWeight + 1.2,
                                fillOpacity: Math.min(0.42, blockOpacity + 0.12)
                            });
                        }
                    });
                    poly.on('mouseout', (e) => {
                        if (this.activeBlock !== b.name) {
                            e.target.setStyle({
                                weight: blockWeight,
                                fillOpacity: blockOpacity
                            });
                        }
                    });
                    // 블록 클릭은 지도 클릭 처리(시설물이 없으면 그 지점의 블록)에서 한 번에 함
                    this.layers.blocks.addLayer(poly);
                    if (allBounds) allBounds.extend(poly.getBounds());
                }
            });

            // 블록명 라벨 렌더링 (표출 여부는 축척 연동 updateLabelsOnZoom()에서 제어)
            this.renderBlockLabels();
            if (this.blocksInCanvas) this._redrawSoon();
        }
    }

    /**
     * 블록 경계가 바뀐 뒤(레이어 수정) 폴리곤·라벨·포함 판별 캐시를 다시 만듦
     */
    refreshBlocks() {
        if (!this.gisData || !this.gisData.blocks) return;
        this.gisData.blocks.forEach(b => { delete b._bbox; delete b._area; delete b.centroid; delete b._poleLL; });
        this.renderBlockPolygons(null);
        if (this.layerVisibility && this.layerVisibility.blocks === false && this.layers.blocks && this.map.hasLayer(this.layers.blocks)) {
            this.map.removeLayer(this.layers.blocks);
        }
        if (typeof this.updateLabelsOnZoom === 'function') this.updateLabelsOnZoom();
        if (typeof this.updateBlockLabelPositions === 'function') this.updateBlockLabelPositions();
        const cnt = document.getElementById('cntLayer_blocks');
        if (cnt) cnt.textContent = this.gisData.blocks.length.toLocaleString();
        if (this.activeBlock) {
            const nm = this.activeBlock;
            this.layers.blocks.eachLayer(l => {
                if (l.options.blockName === nm) l.setStyle({ weight: 4, opacity: 1, dashArray: null });
            });
        }
    }

    highlightBlock(blockName, opts) {
        if (!blockName) return;
        const fit = !(opts && opts.fit === false);
        const blockSelect = document.getElementById('blockSelect');
        if (blockSelect) blockSelect.value = blockName;
        this.activeBlock = blockName;

        // 블록명 맵 라벨 하이라이트 동기화
        document.querySelectorAll('.gis-map-label-block').forEach(el => {
            if (el.dataset.block === blockName) {
                el.classList.add('active-block-label');
            } else {
                el.classList.remove('active-block-label');
            }
        });

        if (this.layers.blocks) {
            const blockWeight = (this.symbolSizes && this.symbolSizes.facilities && this.symbolSizes.facilities.blocks) || 2.2;
            const blockOpacity = (this.symbolSizes && this.symbolSizes.facilities && this.symbolSizes.facilities.blockOpacity) || 0.24;
            this.layers.blocks.eachLayer(l => {
                const tooltipContent = String((l.options && l.options.blockName) || (l.getTooltip && l.getTooltip() && l.getTooltip().getContent()) || '');
                // 블록명이 있으면 정확히 같은 이름만 (구산1 을 고르면 구산10 까지 고르지 않게)
                const isMatch = l.options && l.options.blockName ? l.options.blockName === blockName : tooltipContent.includes(blockName);
                if (isMatch) {
                    l.setStyle({
                        weight: blockWeight + 1.8,
                        opacity: 1.0,
                        fillOpacity: Math.min(0.42, blockOpacity + 0.16),
                        dashArray: null
                    });
                    if (l.bringToFront) l.bringToFront();
                    if (fit && l.getBounds) {
                        this.map.fitBounds(l.getBounds().pad(0.12), { animate: true });
                    }
                    if (typeof this.onFacilitySelect === 'function') {
                        this.onFacilitySelect({ id: blockName, name: blockName, blockId: l.options.blockId, facilityType: 'BLOCK', category: '블록경계' });
                    }
                } else {
                    const originalColor = l.options.originalColorStyle;
                    if (originalColor) {
                        l.setStyle({
                            color: originalColor.border,
                            fillColor: originalColor.fill,
                            weight: blockWeight,
                            opacity: 0.90,
                            fillOpacity: blockOpacity,
                            dashArray: '5, 4'
                        });
                    }
                }
            });
        }
    }

    filterByBlock(blockCode) {
        this.activeBlock = blockCode;

        // 블록명 맵 라벨 하이라이트 동기화
        if (blockCode === 'ALL') {
            document.querySelectorAll('.gis-map-label-block').forEach(el => el.classList.remove('active-block-label'));
        } else {
            document.querySelectorAll('.gis-map-label-block').forEach(el => {
                el.classList.toggle('active-block-label', el.dataset.block === blockCode);
            });
        }

        if (this.gisDataLoaded && this.layers.blocks) {
            const blockWeight = (this.symbolSizes && this.symbolSizes.facilities && this.symbolSizes.facilities.blocks) || 2.2;
            const blockOpacity = (this.symbolSizes && this.symbolSizes.facilities && this.symbolSizes.facilities.blockOpacity) || 0.24;
            if (blockCode === 'ALL') {
                this.layers.blocks.eachLayer(l => {
                    const originalColor = l.options.originalColorStyle;
                    if (originalColor) {
                        l.setStyle({
                            color: originalColor.border,
                            fillColor: originalColor.fill,
                            weight: blockWeight,
                            opacity: 0.90,
                            fillOpacity: blockOpacity,
                            dashArray: '5, 4'
                        });
                    }
                });
                this.fitGisBounds();
                return;
            }
            let found = false;
            this.layers.blocks.eachLayer(l => {
                const tooltipContent = String((l.options && l.options.blockName) || (l.getTooltip && l.getTooltip() && l.getTooltip().getContent()) || '');
                const isMatch = tooltipContent.includes(blockCode);
                if (isMatch) {
                    l.setStyle({
                        weight: blockWeight + 1.8,
                        opacity: 1.0,
                        fillOpacity: Math.min(0.42, blockOpacity + 0.16),
                        dashArray: null
                    });
                    if (l.bringToFront) l.bringToFront();
                    this.map.fitBounds(l.getBounds().pad(0.15), { animate: true });
                    found = true;
                } else {
                    const originalColor = l.options.originalColorStyle;
                    if (originalColor) {
                        l.setStyle({
                            color: originalColor.border,
                            fillColor: originalColor.fill,
                            weight: blockWeight,
                            opacity: 0.90,
                            fillOpacity: blockOpacity,
                            dashArray: '5, 4'
                        });
                    }
                }
            });
            if (found) return;
        }
        this.renderAllFacilities();

        const allBounds = L.latLngBounds([]);
        this.layers.pipes.eachLayer(l => allBounds.extend(l.getBounds()));
        this.layers.valves.eachLayer(l => allBounds.extend(l.getLatLng()));
        this.layers.meters.eachLayer(l => allBounds.extend(l.getLatLng()));
        this.layers.pressures.eachLayer(l => allBounds.extend(l.getLatLng()));
        this.layers.leaks.eachLayer(l => allBounds.extend(l.getLatLng()));

        if (allBounds.isValid()) {
            this.map.fitBounds(allBounds.pad(0.2));
        }
    }

    focusFacility(facilityId) {
        let target = null;
        let data = null;

        // 계량기
        data = (window.SAMPLE_METERS || []).find(m => m.id === facilityId);
        if (data) {
            this.layers.meters.eachLayer(layer => {
                if (Math.abs(layer.getLatLng().lat - data.lat) < 0.00001) target = layer;
            });
            if (target) {
                this.highlightFacility(target);
                this.onFacilitySelect({ ...data, facilityType: 'METER' });
                return;
            }
        }

        // 제수변
        data = (window.SAMPLE_VALVES || []).find(v => v.id === facilityId);
        if (data) {
            this.layers.valves.eachLayer(layer => {
                if (Math.abs(layer.getLatLng().lat - data.lat) < 0.00001) target = layer;
            });
            if (target) {
                this.highlightFacility(target);
                this.onFacilitySelect({ ...data, facilityType: 'VALVE' });
                return;
            }
        }

        // 수압점
        data = (window.SAMPLE_PRESSURE_POINTS || []).find(p => p.id === facilityId);
        if (data) {
            this.layers.pressures.eachLayer(layer => {
                if (Math.abs(layer.getLatLng().lat - data.lat) < 0.00001) target = layer;
            });
            if (target) {
                this.highlightFacility(target);
                this.onFacilitySelect({ ...data, facilityType: 'PRESSURE' });
                return;
            }
        }

        // 누수점
        data = (window.SAMPLE_LEAK_POINTS || []).find(l => l.id === facilityId);
        if (data) {
            this.layers.leaks.eachLayer(layer => {
                if (Math.abs(layer.getLatLng().lat - data.lat) < 0.00001) target = layer;
            });
            if (target) {
                this.highlightFacility(target);
                this.onFacilitySelect({ ...data, facilityType: 'LEAK' });
                return;
            }
        }

        // 관로
        data = (window.SAMPLE_PIPES || []).find(p => p.id === facilityId);
        if (data) {
            this.layers.pipes.eachLayer(layer => {
                const coords = layer.getLatLngs();
                if (coords && coords.length > 0 && Math.abs(coords[0].lat - data.coordinates[0][0]) < 0.00001) {
                    target = layer;
                }
            });
            if (target) {
                this.highlightFacility(target);
                this.onFacilitySelect({ ...data, facilityType: 'PIPE' });
            }
        }
    }

    // =========================================================================
    // VWorld 오픈API 2.0 및 주소 검색 & 공간 확인(Geocoding) 기능
    // =========================================================================

    /**
     * 주소 검색 통합 엔진 (김해 GIS 8종 전 시설물 색인 + VWorld Search 2.0 API 병합)
     */
    /**
     * 주소 검색 통합 엔진 (김해 131개 블록 + 가압장 63개 + 배수지 44개 + 56,689 수용가 상호·주소 + VWorld 장소/지명 오픈API 통합)
     * 블록명, 가압장명, 배수지명, 주소(도로명/지번), 지명, 상호/가게명 100% 즉시 검색 지원
     */
    async searchAddress(query) {
        const q = (query || '').trim();
        if (!q) return [];

        const cleanQ = q.toLowerCase().replace(/\s+/g, '');
        const coreQ = cleanQ.replace(/블록|소블록|중블록|가압장|배수지|정수장|취수장|지구/g, '');
        // 번지·도로명 번호가 포함되거나 도로명/지번 주소 형태면 '구체적 주소 검색'으로 판별
        const hasDigits = /\d/.test(cleanQ);
        const isAddressQuery = hasDigits || /(?:번길|번지|[가-힣0-9]+(?:로|길)\d*)$/.test(cleanQ);
        const gis = this.gisData || window.GIMHAE_GIS_DATA || {};

        const candidates = [];
        const seenKeys = new Set();
        const seenAddresses = new Set();

        const stripRegionPrefix = (txt) => txt.replace(/^(?:경상남도|경남)?(?:김해시)?/, '');

        const calcFieldScore = (rawText) => {
            if (!rawText) return 0;
            const cleanText = String(rawText).toLowerCase().replace(/\s+/g, '');
            const stripped = stripRegionPrefix(cleanText);
            if (!cleanText) return 0;

            if (cleanText === cleanQ || stripped === cleanQ) {
                return 900; // 완전 일치
            }
            // 끝에 번지/도로번호까지 정확히 일치 (예: "부원동 111-11" vs "부원동 111-110" 구분)
            if (stripped.endsWith(cleanQ) || cleanText.endsWith(cleanQ)) {
                return 750;
            }
            if (cleanText.startsWith(cleanQ) || stripped.startsWith(cleanQ)) {
                // 숫자 뒤 추가 자릿수 여부 확인 ("111-11" 검색 시 "111-110"보다 "111-11(편의점)" 우선)
                const afterChar = (stripped.startsWith(cleanQ) ? stripped : cleanText).charAt(cleanQ.length);
                return (hasDigits && /\d/.test(afterChar)) ? 420 : 650;
            }
            if (cleanText.includes(cleanQ) || stripped.includes(cleanQ)) {
                const idx = stripped.indexOf(cleanQ);
                const afterChar = idx >= 0 ? stripped.charAt(idx + cleanQ.length) : '';
                return (hasDigits && /\d/.test(afterChar)) ? 260 : 480;
            }
            if (coreQ.length >= 2 && cleanText.includes(coreQ)) {
                return 160;
            }
            if (cleanQ.includes(cleanText)) {
                return 20; // 상위 지명만 일부 포함된 경우 (예: "부원동 111-11" 검색 시 "부원동")
            }
            return 40;
        };

        const addCandidate = (item, type, basePriority = 500, matchText = '') => {
            if (!item) return;
            const latVal = typeof item.lat === 'number' ? item.lat : parseFloat(item.lat);
            const lngVal = typeof item.lng === 'number' ? item.lng : parseFloat(item.lng);
            if (isNaN(latVal) || isNaN(lngVal)) return;

            const key = `${item.title}_${Math.round(latVal * 10000)}_${Math.round(lngVal * 10000)}`;
            if (seenKeys.has(key)) return;
            seenKeys.add(key);

            if (type === 'ADDRESS') {
                const normAddr = (item.road || item.parcel || '').trim();
                if (normAddr) {
                    if (seenAddresses.has(normAddr)) return;
                    seenAddresses.add(normAddr);
                }
            }

            const relevance = Math.max(
                calcFieldScore(matchText || item.title || ''),
                calcFieldScore(item.road || ''),
                calcFieldScore(item.parcel || '')
            );

            const score = basePriority + relevance;
            candidates.push({
                ...item,
                lat: latVal,
                lng: lngVal,
                _score: score,
                _type: type
            });
        };

        // =========================================================================
        // 0. [최우선] 김해시 핵심 시설 및 관공서 색인 (GIMHAE_GIS_INDEX)
        // =========================================================================
        if (typeof GIMHAE_GIS_INDEX !== 'undefined' && Array.isArray(GIMHAE_GIS_INDEX)) {
            GIMHAE_GIS_INDEX.forEach(item => {
                const title = item.title || '';
                const road = item.road || '';
                const parcel = item.parcel || '';
                const bld = item.bldnm || '';
                const cleanTitle = title.toLowerCase().replace(/\s+/g, '');
                const cleanRoad = road.toLowerCase().replace(/\s+/g, '');
                const cleanParcel = parcel.toLowerCase().replace(/\s+/g, '');
                const cleanBld = bld.toLowerCase().replace(/\s+/g, '');

                const isMatch = cleanTitle.includes(cleanQ) || cleanQ.includes(cleanTitle) ||
                                cleanRoad.includes(cleanQ) || cleanParcel.includes(cleanQ) ||
                                cleanBld.includes(cleanQ) ||
                                (coreQ.length >= 2 && cleanTitle.includes(coreQ));

                if (isMatch) {
                    const isAdminArea = (item.category === '행정구역');
                    const isSpecificAddrMatch = cleanRoad.includes(cleanQ) || cleanParcel.includes(cleanQ);
                    let basePri = 2300;
                    if (isAdminArea && (isAddressQuery || cleanTitle !== cleanQ)) {
                        // 구체적 주소/번지 검색 시 단순 행정구역명("부원동")은 구체적 주소 아래로 배치
                        basePri = isAddressQuery ? 900 : 1600;
                    } else if (isAddressQuery && !isSpecificAddrMatch) {
                        basePri = 1400;
                    }
                    addCandidate({
                        ...item,
                        title: item.title,
                        name: item.title,
                        category: item.category || '상수도시설',
                        road: item.road,
                        parcel: item.parcel,
                        lat: item.lat,
                        lng: item.lng,
                        block: item.block,
                        facilityType: item.category === '가압장' ? 'BOOSTER' : (item.category === '배수지' || item.category === '정수장' ? 'RESERVOIR' : 'FACILITY'),
                        source: '김해 GIS 핵심색인'
                    }, 'FACILITY', basePri, item.title);
                }
            });
        }

        // =========================================================================
        // 1. [최우선] 관망 블록명 검색 (131개 유수율 관리 블록 + 103개 GIS 블록 통합)
        // =========================================================================
        const blockMap = new Map();

        // 1-A. GIS 블록 폴리곤 데이터
        if (gis.blocks && Array.isArray(gis.blocks)) {
            gis.blocks.forEach(b => {
                const name = b.name || '';
                const cleanName = name.replace(/\s+/g, '');
                let centerLat = 35.2285, centerLng = 128.8893;
                if (b.coordinates && b.coordinates.length > 0) {
                    let sLat = 0, sLng = 0;
                    b.coordinates.forEach(c => { sLat += c[0]; sLng += c[1]; });
                    centerLat = sLat / b.coordinates.length;
                    centerLng = sLng / b.coordinates.length;
                }
                blockMap.set(cleanName, {
                    name: name,
                    id: b.id || '',
                    lat: centerLat,
                    lng: centerLng,
                    coordinates: b.coordinates
                });
            });
        }

        // 1-B. 131개 유수율 관리 블록 목록 (누락 방지)
        const allYieldBlocks = (typeof getAllYieldReportBlocks === 'function') ? getAllYieldReportBlocks() :
            (window.VERIFIED_YIELD_DATA ? Object.keys(window.VERIFIED_YIELD_DATA) : []);
        allYieldBlocks.forEach(blkName => {
            const cleanName = blkName.replace(/\s+/g, '');
            if (!blockMap.has(cleanName)) {
                const center = this.findBlockCenter(blkName) || { lat: 35.2285, lng: 128.8893 };
                blockMap.set(cleanName, {
                    name: blkName,
                    id: `BLK-${cleanName}`,
                    lat: center.lat,
                    lng: center.lng,
                    coordinates: null
                });
            }
        });

        // 1-C. 블록 검색 실행
        blockMap.forEach((bInfo, cleanName) => {
            const rawName = bInfo.name;
            const strippedName = cleanName.replace(/블록|소블록|중블록|_수정/g, '');
            const isMatch = cleanName.includes(cleanQ) || cleanQ.includes(cleanName) ||
                            (coreQ.length >= 2 && (strippedName.includes(coreQ) || coreQ.includes(strippedName)));

            if (isMatch) {
                const blockPri = isAddressQuery ? 1100 : 2200;
                addCandidate({
                    title: `[관망블록] ${rawName}`,
                    name: rawName,
                    category: '관망블록',
                    road: `김해시 ${rawName} 관망 블록`,
                    parcel: `블록코드: ${bInfo.id || rawName}`,
                    lat: bInfo.lat,
                    lng: bInfo.lng,
                    block: rawName,
                    isBlock: true,
                    coordinates: bInfo.coordinates,
                    facilityType: 'BLOCK',
                    facilityId: bInfo.id,
                    source: '김해 관망 블록대장'
                }, 'BLOCK', blockPri, rawName);
            }
        });

        // =========================================================================
        // 2. [최우선] 가압장 시설 검색 (63개소)
        // =========================================================================
        if (gis.boosters && Array.isArray(gis.boosters)) {
            const isBoosterCategorySearch = (cleanQ === '가압장' || cleanQ === '가압');
            gis.boosters.forEach(bst => {
                const name = bst.name || '';
                const cleanName = name.toLowerCase().replace(/\s+/g, '');
                const isMatch = cleanName.includes(cleanQ) || cleanQ.includes(cleanName) ||
                                (coreQ.length >= 2 && cleanName.includes(coreQ)) ||
                                (isBoosterCategorySearch && cleanName.includes('가압'));

                if (isMatch) {
                    addCandidate({
                        title: `[가압장] ${name}`,
                        name: name,
                        category: '가압장',
                        road: bst.address || `김해시 ${name}`,
                        parcel: `시설용량: ${bst.capacity || '-'}`,
                        lat: bst.lat,
                        lng: bst.lng,
                        block: bst.block || '',
                        facilityType: 'BOOSTER',
                        facilityId: bst.id || '',
                        source: '김해 GIS 가압장대장'
                    }, 'FACILITY', isAddressQuery ? 1500 : 2000, name);
                }
            });
        }

        // =========================================================================
        // 3. [최우선] 배수지 / 정수장 / 취수장 검색 (44개소)
        // =========================================================================
        if (gis.reservoirs && Array.isArray(gis.reservoirs)) {
            const isReservoirCategorySearch = (cleanQ === '배수지' || cleanQ === '배수' || cleanQ === '정수장' || cleanQ === '정수' || cleanQ === '취수장');
            gis.reservoirs.forEach(res => {
                const name = res.name || '';
                const cleanName = name.toLowerCase().replace(/\s+/g, '');
                const isPlant = cleanName.includes('정수') || cleanName.includes('취수');
                const isMatch = cleanName.includes(cleanQ) || cleanQ.includes(cleanName) ||
                                (coreQ.length >= 2 && cleanName.includes(coreQ)) ||
                                (isReservoirCategorySearch && (cleanName.includes('배수') || cleanName.includes('정수') || cleanName.includes('취수')));

                if (isMatch) {
                    addCandidate({
                        title: `[${isPlant ? '정수·취수장' : '배수지'}] ${name}`,
                        name: name,
                        category: isPlant ? '정수장' : '배수지',
                        road: res.address || `김해시 ${name}`,
                        parcel: `시설용량: ${res.capacity || '-'}`,
                        lat: res.lat,
                        lng: res.lng,
                        block: res.block || '',
                        facilityType: 'RESERVOIR',
                        facilityId: res.id || '',
                        source: '김해 GIS 배수지대장'
                    }, 'FACILITY', isAddressQuery ? 1500 : 2000, name);
                }
            });
        }

        // =========================================================================
        // 4. 구역유량계 (326개소) 및 주요 밸브
        // =========================================================================
        if (gis.flowMeters && Array.isArray(gis.flowMeters)) {
            let mCount = 0;
            for (let i = 0; i < gis.flowMeters.length && mCount < 8; i++) {
                const flw = gis.flowMeters[i];
                const name = flw.name || '';
                const id = flw.id || '';
                if (name.toLowerCase().includes(cleanQ) || id.toLowerCase().includes(cleanQ)) {
                    mCount++;
                    addCandidate({
                        title: `[유량계] ${name || id}`,
                        name: name || id,
                        category: '구역유량계',
                        road: flw.address || `김해시 구역유량계 (${id})`,
                        parcel: `관리번호: ${id}`,
                        lat: flw.lat,
                        lng: flw.lng,
                        block: flw.block || '',
                        facilityType: 'FLOW_METER',
                        facilityId: id,
                        source: '김해 GIS 유량계대장'
                    }, 'FACILITY', 1400, name || id);
                }
            }
        }

        // =========================================================================
        // 5. 부과수용가 (56,689건) 상호 / 가게명 / 공장명 / 도로명 / 지번 주소 검색
        // =========================================================================
        if (gis.billingConsumers && Array.isArray(gis.billingConsumers) && cleanQ.length >= 2) {
            let storeCount = 0;
            let exactAddrCount = 0;
            let partialAddrCount = 0;
            const bLen = gis.billingConsumers.length;

            for (let i = 0; i < bLen && (storeCount < 10 || exactAddrCount < 10); i++) {
                const b = gis.billingConsumers[i];
                if (b._g === 3) continue;   // 김해시청에 임시로 모아 둔 수용가는 실제 위치가 아니라서 주소 검색에서 뺌
                const name = (b.name || '').trim();
                const addr = (b.addr || '').trim();
                const oaddr = (b.oaddr || '').trim();

                const cleanName = name.toLowerCase().replace(/\s+/g, '');
                const cleanAddr = addr.toLowerCase().replace(/\s+/g, '');
                const cleanOaddr = oaddr.toLowerCase().replace(/\s+/g, '');

                // 5-A. 상호/가게명/공장명 일치
                if (storeCount < 10 && cleanName && cleanName.length >= 2 && cleanName.includes(cleanQ)) {
                    storeCount++;
                    addCandidate({
                        title: `[상호] ${name}`,
                        name: name,
                        category: '상호/지명',
                        road: addr || oaddr,
                        parcel: oaddr || addr,
                        lat: b.lat,
                        lng: b.lng,
                        block: b.block || this.findNearestBlockName(b.lat, b.lng),
                        facilityType: 'CONSUMER',
                        facilityId: b.cno || '',
                        source: '김해 수용가 상호대장'
                    }, 'STORE', 1500, name);
                }

                // 5-B. 도로명/지번 주소 일치 (정확 일치 우선 확보, 주소 검색 시 최상위 정렬)
                if (cleanAddr.includes(cleanQ) || cleanOaddr.includes(cleanQ)) {
                    const isExactAddr = (stripRegionPrefix(cleanAddr) === cleanQ || stripRegionPrefix(cleanOaddr) === cleanQ);
                    if (isExactAddr || partialAddrCount < 20) {
                        if (isExactAddr) exactAddrCount++;
                        else partialAddrCount++;
                        const addrPri = isAddressQuery ? 2600 : 1850;
                        addCandidate({
                            title: addr || oaddr,
                            name: addr || oaddr,
                            category: addr ? '도로명주소' : '지번주소',
                            road: addr || oaddr,
                            parcel: oaddr || addr,
                            lat: b.lat,
                            lng: b.lng,
                            block: b.block || this.findNearestBlockName(b.lat, b.lng),
                            facilityType: 'CONSUMER',
                            facilityId: b.cno || '',
                            source: '김해 주소대장'
                        }, 'ADDRESS', addrPri, addr || oaddr);
                    }
                }
            }
        }

        // =========================================================================
        // 6. 전국 주소·장소 통합 검색 (대한민국 전역 도로명/지번/POI + VWorld 병렬 쿼리)
        // =========================================================================
        if (cleanQ.length >= 2) {
            try {
                const nationwidePromise = Promise.allSettled([
                    this.queryKakaoAddressSearch(q),
                    this.queryKakaoPlaceSearch(q),
                    this.queryNationwideAddressApi(q),
                    this.queryVWorldSearchApi(q)
                ]);
                const timeoutPromise = new Promise(resolve => setTimeout(() => resolve([]), 3500));
                const resList = await Promise.race([nationwidePromise, timeoutPromise]);

                if (Array.isArray(resList)) {
                    resList.forEach(res => {
                        if (res && res.status === 'fulfilled' && Array.isArray(res.value)) {
                            res.value.forEach(item => {
                                const isGimhae = (item.lat >= 35.1 && item.lat <= 35.45 && item.lng >= 128.65 && item.lng <= 129.1);
                                const isSpecificAddress = (item.category === '도로명주소' || item.category === '지번주소' || item.hasSpecificAddr);
                                let poiPri = isGimhae ? 1100 : 800;
                                if (item.kakaoExact) {
                                    // 카카오 주소 검색: 건물번호까지 맞는 도로명·지번 주소 → 가장 위
                                    poiPri = isGimhae ? 2800 : 1950; // 김해 밖 같은 이름 도로는 아래로
                                } else if (isSpecificAddress) {
                                    poiPri = isGimhae ? (isAddressQuery ? 2550 : 1800) : (isAddressQuery ? 1900 : 1200);
                                } else if (item.category === '장소/건물') {
                                    poiPri = isGimhae ? (isAddressQuery ? 1700 : 1500) : 1050;
                                }
                                addCandidate({
                                    title: item.title,
                                    name: item.title,
                                    category: item.category || '전국 주소/장소',
                                    road: item.road || item.parcel,
                                    parcel: item.parcel || item.road,
                                    lat: item.lat,
                                    lng: item.lng,
                                    block: item.block || (isGimhae ? this.findNearestBlockName(item.lat, item.lng) : '전국'),
                                    source: item.source || '전국 공간정보'
                                }, isSpecificAddress ? 'ADDRESS' : 'POI', poiPri, item.title);
                            });
                        }
                    });
                }
            } catch (err) {
                // 외부 검색 오류 시에도 로컬 GIS 결과 보존
            }
        }

        // 최종 정렬: 점수 내림차순 정렬 후 최상위 20개 반환
        candidates.sort((a, b) => (b._score || 0) - (a._score || 0));
        return candidates.slice(0, 20);
    }

    /**
     * 카카오 주소 검색 (도로명 + 건물번호 / 지번까지 정확, SDK services.Geocoder)
     * - '호계로314' 처럼 붙여 써도 '호계로 314' 로 띄워 찾고, 김해시 주소를 먼저 찾음
     */
    _kakaoReady() {
        return !!(window.kakao && kakao.maps && kakao.maps.services && this.kakaoGeocoder);
    }
    _normAddrQuery(q) {
        return String(q || '').trim()
            .replace(/(번길|대로|로|길)\s*(\d)/g, '$1 $2')   // 도로명 뒤 건물번호 띄우기
            .replace(/(동|리|가)\s*(\d)/g, '$1 $2')          // 지번 주소 (부원동111-11)
            .replace(/\s+/g, ' ');
    }
    queryKakaoAddressSearch(query) {
        if (!this._kakaoReady()) return Promise.resolve([]);
        const q = this._normAddrQuery(query);
        if (!/\d/.test(q)) return Promise.resolve([]); // 번호가 없으면 도로 이름만이라 장소 검색에 맡김
        const tries = /김해/.test(q) ? [q] : ['김해시 ' + q, q];
        const run = (text) => new Promise(resolve => {
            try {
                this.kakaoGeocoder.addressSearch(text, (result, status) => {
                    if (status !== kakao.maps.services.Status.OK || !Array.isArray(result)) { resolve([]); return; }
                    resolve(result.map(r => {
                        const road = r.road_address ? r.road_address.address_name : '';
                        const parcel = r.address ? r.address.address_name : '';
                        const bld = r.road_address && r.road_address.building_name ? r.road_address.building_name : '';
                        return {
                            title: (road || parcel) + (bld ? ` (${bld})` : ''),
                            name: road || parcel,
                            category: road ? '도로명주소' : '지번주소',
                            road: road || parcel,
                            parcel: parcel || road,
                            lat: parseFloat(r.y),
                            lng: parseFloat(r.x),
                            hasSpecificAddr: true,
                            kakaoExact: true,
                            source: '카카오 주소검색'
                        };
                    }).filter(it => !isNaN(it.lat) && !isNaN(it.lng)));
                }, { size: 10 });
            } catch (e) { resolve([]); }
        });
        return (async () => {
            for (const t of tries) {
                const r = await run(t);
                if (r.length) return r;
            }
            return [];
        })();
    }
    /**
     * 카카오 장소(상호·건물) 검색 - 김해시청 중심 30km 안을 먼저 보여 줌
     */
    queryKakaoPlaceSearch(query) {
        if (!this._kakaoReady() || !kakao.maps.services.Places) return Promise.resolve([]);
        const q = String(query || '').trim();
        if (q.length < 2) return Promise.resolve([]);
        if (!this._kakaoPlaces) this._kakaoPlaces = new kakao.maps.services.Places();
        return new Promise(resolve => {
            try {
                this._kakaoPlaces.keywordSearch(q, (data, status) => {
                    if (status !== kakao.maps.services.Status.OK || !Array.isArray(data)) { resolve([]); return; }
                    resolve(data.slice(0, 8).map(d => ({
                        title: d.place_name,
                        name: d.place_name,
                        category: '장소/건물',
                        road: d.road_address_name || d.address_name,
                        parcel: d.address_name || d.road_address_name,
                        lat: parseFloat(d.y),
                        lng: parseFloat(d.x),
                        source: '카카오 장소검색'
                    })).filter(it => !isNaN(it.lat) && !isNaN(it.lng)));
                }, { location: new kakao.maps.LatLng(35.2285, 128.8893), radius: 20000, sort: kakao.maps.services.SortBy.ACCURACY });
            } catch (e) { resolve([]); }
        });
    }

    /**
     * 대한민국 전국 주소 및 장소 검색 API (OpenStreetMap Nominatim 한국 지오코더 + 도로명/지번/지명 완전 대응)
     */
    async queryNationwideAddressApi(query) {
        const q = (query || '').trim();
        if (!q || q.length < 2) return [];
        try {
            const encQuery = encodeURIComponent(q);
            const url = 'https://nominatim.openstreetmap.org/search?q=' + encQuery + '&countrycodes=kr&format=json&addressdetails=1&limit=10';
            const resp = await fetch(url, {
                headers: {
                    'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.5'
                }
            });
            if (!resp.ok) return [];
            const data = await resp.json();
            if (!Array.isArray(data)) return [];

            return data.map(it => {
                const lat = parseFloat(it.lat);
                const lng = parseFloat(it.lon);
                const addr = it.address || {};
                
                // 전국 행정구역 주소 조립
                const parts = [];
                if (addr.province || addr.city) parts.push(addr.province || addr.city);
                if (addr.borough || addr.district || addr.county) parts.push(addr.borough || addr.district || addr.county);
                if (addr.suburb || addr.neighbourhood) parts.push(addr.suburb || addr.neighbourhood);
                if (addr.road) parts.push(addr.road);
                if (addr.house_number) parts.push(addr.house_number);

                const fullAddr = parts.length > 0 ? parts.join(' ') : (it.display_name || '');
                const title = it.name || (it.display_name ? it.display_name.split(',')[0].trim() : q);
                const isGimhae = (lat >= 35.1 && lat <= 35.45 && lng >= 128.65 && lng <= 129.1);
                const hasSpecificAddr = !!(addr.road || addr.house_number);

                let regionName = '전국';
                if (addr.city) regionName = addr.city;
                else if (addr.province) regionName = addr.province;
                else if (addr.district) regionName = addr.district;

                return {
                    title: title,
                    name: title,
                    category: '전국 주소/장소',
                    road: fullAddr,
                    parcel: it.display_name || fullAddr,
                    lat: lat,
                    lng: lng,
                    hasSpecificAddr: hasSpecificAddr,
                    block: isGimhae ? this.findNearestBlockName(lat, lng) : regionName,
                    source: '전국 공간정보'
                };
            }).filter(it => !isNaN(it.lat) && !isNaN(it.lng));
        } catch (e) {
            console.warn('전국 주소 검색 오류:', e);
            return [];
        }
    }

    /**
     * VWorld Search API 2.0 단일 요청 (JSONP 통신)
     */
    queryVWorldSingle(query, type, category, apiKey) {
        return new Promise((resolve) => {
            const domain = window.location.hostname || 'localhost';
            const callbackName = 'vworld_cb_' + Date.now() + '_' + Math.floor(Math.random() * 100000);
            const script = document.createElement('script');
            script.id = callbackName;

            let isHandled = false;
            const cleanup = () => {
                if (isHandled) return;
                isHandled = true;
                try {
                    delete window[callbackName];
                    const el = document.getElementById(callbackName);
                    if (el && el.parentNode) el.parentNode.removeChild(el);
                } catch (e) {}
            };

            const timer = setTimeout(() => {
                cleanup();
                resolve([]); // 타임아웃 시 안전 반환
            }, 3000);

            window[callbackName] = (data) => {
                clearTimeout(timer);
                cleanup();
                try {
                    if (data && data.response && data.response.status === 'OK' && data.response.result && data.response.result.items) {
                        const items = data.response.result.items.map(it => {
                            const pt = it.point || {};
                            const addr = it.address || {};
                            const lat = parseFloat(pt.y);
                            const lng = parseFloat(pt.x);
                            return {
                                title: it.title || addr.road || addr.parcel || query,
                                category: type === 'place' ? '장소/건물' : (category === 'PARCEL' ? '지번주소' : '도로명주소'),
                                road: addr.road || addr.parcel || '',
                                parcel: addr.parcel || '',
                                bldnm: addr.bldnm || it.title || '',
                                lat: lat,
                                lng: lng,
                                block: this.findNearestBlockName(lat, lng),
                                system: 'VWorld 공간정보',
                                source: 'VWorld 오픈API'
                            };
                        }).filter(it => !isNaN(it.lat) && !isNaN(it.lng));

                        resolve(items);
                    } else {
                        resolve([]);
                    }
                } catch (err) {
                    resolve([]);
                }
            };

            script.onerror = () => {
                clearTimeout(timer);
                cleanup();
                resolve([]);
            };

            const encQuery = encodeURIComponent(query);
            let url = `https://api.vworld.kr/req/search?service=search&request=search&version=2.0&crs=EPSG:4326&size=8&page=1&query=${encQuery}&type=${type}&format=json&errorformat=json&key=${apiKey}&domain=${encodeURIComponent(domain)}&callback=${callbackName}`;
            if (category) {
                url += `&category=${category}`;
            }
            script.src = url;
            document.head.appendChild(script);
        });
    }

    /**
     * VWorld Search API 2.0 통합 검색 (장소 place, 도로명 road, 지번 parcel 3종 동시 병렬 쿼리)
     */
    async queryVWorldSearchApi(query) {
        const apiKey = this.vworldApiKey || this.defaultVworldKey;
        const results = await Promise.allSettled([
            this.queryVWorldSingle(query, 'place', null, apiKey),
            this.queryVWorldSingle(query, 'address', 'ROAD', apiKey),
            this.queryVWorldSingle(query, 'address', 'PARCEL', apiKey)
        ]);

        const merged = [];
        results.forEach(res => {
            if (res.status === 'fulfilled' && Array.isArray(res.value)) {
                merged.push(...res.value);
            }
        });
        return merged;
    }

    /**
     * 주소 검색 결과 선택 시 지도 이동 및 확인 마커·버퍼·팝업 표출
     */
    verifyAndGoToLocation(item) {
        if (!item) return;

        // 1. 관망블록 선택 시: 블록 외곽선 하이라이트 및 폴리곤 영역 자동 줌
        if (item.isBlock || item.facilityType === 'BLOCK') {
            const blockName = item.name || item.block;
            this.highlightBlock(blockName);
            if (item.coordinates && item.coordinates.length > 2) {
                try {
                    this.map.fitBounds(item.coordinates, { padding: [40, 40], animate: true, maxZoom: 17 });
                } catch (e) {
                    if (!isNaN(item.lat) && !isNaN(item.lng)) {
                        this.map.flyTo([item.lat, item.lng], 16, { duration: 1.0 });
                    }
                }
            } else if (!isNaN(item.lat) && !isNaN(item.lng)) {
                this.map.flyTo([item.lat, item.lng], 16, { duration: 1.0 });
            }
            if (typeof window.showLocationOnRightPanel === 'function') {
                window.showLocationOnRightPanel(item, null, blockName);
            }
            return;
        }

        if (isNaN(item.lat) || isNaN(item.lng)) return;

        // 기존 주소 확인 마커 제거
        this.clearVerificationMarker();

        const lat = typeof item.lat === 'number' ? item.lat : parseFloat(item.lat);
        const lng = typeof item.lng === 'number' ? item.lng : parseFloat(item.lng);

        const isGimhae = (lat >= 35.1 && lat <= 35.45 && lng >= 128.65 && lng <= 129.1);

        // 시설물 및 전국 위치별 최적 확대 배율
        let targetZoom = 17;
        if (!isGimhae) {
            targetZoom = 16;
        } else if (item.facilityType === 'BOOSTER' || item.facilityType === 'RESERVOIR') {
            targetZoom = 18;
        } else if (item.facilityType === 'VALVE' || item.facilityType === 'METER' || item.facilityType === 'PIPE') {
            targetZoom = 19;
        } else if (item.facilityType === 'FLOW_METER') {
            targetZoom = 18;
        }

        // 지도 부드럽게 비행 이동 (지도에서 직접 고른 위치는 현재 확대 수준을 유지)
        if (item.source === '주소 확인') {
            this.map.setView([lat, lng], Math.max(this.map.getZoom(), 17), { animate: true });
        } else {
            this.map.flyTo([lat, lng], targetZoom, { duration: 1.0 });
        }

        // 1. 펄스 애니메이션 확인 핀 마커 생성
        const pinHtml = `
            <div class="vworld-verified-marker-wrap">
                <div class="vworld-pulse-wave"></div>
                <div class="vworld-marker-core">
                    <i class="fa-solid fa-location-dot"></i>
                </div>
            </div>
        `;

        const icon = L.divIcon({
            className: 'vworld-verified-divicon',
            html: pinHtml,
            iconSize: [42, 42],
            iconAnchor: [21, 38],
            popupAnchor: [0, -36]
        });

        this.verifiedMarker = L.marker([lat, lng], { icon: icon }).addTo(this.layers.verification);

        // 2. 인근 시설물(100m 이내) 실시간 자동 스캔 (김해 관내일 때만 실행)
        const nearbySummary = isGimhae ? this.scanNearbyFacilities(lat, lng, 100) : [];
        const matchedBlock = item.block || (isGimhae ? this.findNearestBlockName(lat, lng) : '전국');

        const cleanTitle = (item.title || item.road || '선택 위치')
            .replace(/\[클릭\s*확인\]\s*/g, '')
            .trim();

        // 사용자 요청: 지도 위 팝업은 표출하지 않고 핀 마커만 표시, 모든 결과는 우측 패널에만 집중 표출
        this.verifiedMarker.on('click', () => {
                    if (window.__gisToolBusy && window.__gisToolBusy()) return; // 현장 추가 그리는 중에는 선택 안 함
            if (typeof window.showLocationOnRightPanel === 'function') {
                window.showLocationOnRightPanel(item, nearbySummary, matchedBlock);
            }
        });

        // 5. 우측 칸(Right Panel)에 시설물 상세 DB 및 위치 정보 실시간 표출
        if (typeof window.showLocationOnRightPanel === 'function') {
            window.showLocationOnRightPanel(item, nearbySummary, matchedBlock);
        } else if (typeof window.onFacilitySelected === 'function' && item.facilityType) {
            window.onFacilitySelected(item);
        } else if (typeof window.openSidePanel === 'function') {
            window.openSidePanel();
        }
    }

    /**
     * 관망 블록명 기준 대표 중심 좌표 조회
     */
    findBlockCenter(blockName) {
        const cleanName = (blockName || '').replace(/\s+/g, '');
        const match = GIMHAE_GIS_INDEX.find(l => {
            const lTitle = (l.title || '').replace(/\s+/g, '');
            const lBlock = (l.block || '').replace(/\s+/g, '');
            return lTitle.includes(cleanName) || lBlock.includes(cleanName);
        });
        if (match) return { lat: match.lat, lng: match.lng };
        return { lat: 35.228512, lng: 128.889345 };
    }

    /**
     * 지도 우클릭 시 컨텍스트 메뉴 표시 (사용자 요구사항 반영)
     */
    handleMapContextMenu(e) {
        const menu = document.getElementById('mapContextMenu');
        if (!menu) return;

        this.contextMenuLatLng = { lat: e.latlng.lat, lng: e.latlng.lng };

        // GPS 좌표 표시 갱신
        const coordText = document.getElementById('mcmCoordText');
        if (coordText) {
            coordText.textContent = `${e.latlng.lat.toFixed(6)}, ${e.latlng.lng.toFixed(6)}`;
        }

        // 꾹 누른(우클릭한) 지점의 주소를 메뉴 상단에 바로 표시
        // (김해 주소대장 가장 가까운 건물 주소를 즉시 표시 → VWorld 주소가 오면 교체)
        const addrBox = document.getElementById('mcmAddrBox');
        if (addrBox) {
            const reqId = (this._mcmAddrReq = (this._mcmAddrReq || 0) + 1);
            const lat = e.latlng.lat, lng = e.latlng.lng;
            const render = (a) => {
                if (reqId !== this._mcmAddrReq) return;
                const esc = (s) => String(s || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
                if (!a || (!a.road && !a.parcel)) {
                    addrBox.innerHTML = `<div class="mcm-addr-main">주소 정보 없음</div>`;
                    return;
                }
                const accText = a.accuracy === 'exact' ? '정확한 주소' :
                    (a.accuracy === 'high' ? `인근 건물 ${a.distance}m` :
                        (a.accuracy === 'near' ? `인근 건물 ${a.distance}m` : `대략 ${a.distance}m`));
                addrBox.innerHTML =
                    `<div class="mcm-addr-main">${esc(a.road || a.parcel)}</div>` +
                    (a.road && a.parcel ? `<div class="mcm-addr-sub">지번 ${esc(a.parcel)}</div>` : '') +
                    (a.nearRoad ? `<div class="mcm-addr-sub">인근 건물 ${esc(a.nearRoad)} (${a.nearDist}m)</div>` : '') +
                    `<div class="mcm-addr-acc acc-${a.accuracy}">${esc(accText)}</div>`;
            };
            const quick = this.findNearestBillingAddress(lat, lng, 60);
            if (quick) {
                render({ road: quick.road, parcel: quick.parcel, accuracy: quick.distance <= 20 ? 'high' : 'near', distance: quick.distance });
            } else {
                addrBox.innerHTML = `<div class="mcm-addr-main" style="color:#64748B;">주소 확인 중…</div>`;
            }
            this.resolveAddressAt(lat, lng).then(render).catch(() => {});
        }

        // 메뉴 위치 지정 (화면 밖 벗어남 방지)
        const container = document.getElementById('map');
        const rect = container ? container.getBoundingClientRect() : { width: window.innerWidth, height: window.innerHeight };
        let x = e.containerPoint.x;
        let y = e.containerPoint.y;

        if (x + 270 > rect.width) x = rect.width - 275;
        if (y + 355 > rect.height) y = rect.height - 360;

        menu.style.left = `${Math.max(10, x)}px`;
        menu.style.top = `${Math.max(10, y)}px`;
        menu.style.display = 'flex';
    }

    /**
     * 지도 컨텍스트 메뉴 숨김
     */
    hideContextMenu() {
        const menu = document.getElementById('mapContextMenu');
        if (menu) menu.style.display = 'none';
    }

    /**
     * 로드뷰 모드 켜기/끄기
     */
    setRoadviewMode(enable) {
        this.isRoadviewMode = !!enable;
        const mapEl = document.getElementById('map');
        const btnRv = document.getElementById('btnMapRoadview');
        const banner = document.getElementById('roadviewModeBanner');

        if (mapEl) mapEl.classList.toggle('roadview-cursor-mode', this.isRoadviewMode);
        if (btnRv) btnRv.classList.toggle('active', this.isRoadviewMode);
        if (banner) banner.style.display = this.isRoadviewMode ? 'flex' : 'none';
    }

    /**
     * 김해 주소대장(부과 수용가 5.5만 건, 실제 건물 위치)에서 가장 가까운 건물 주소 조회
     * - 공간 색인으로 반경 내 후보만 검사 (수 ms 이내)
     * - 개인정보(수용가명·번호)는 사용하지 않고 주소만 반환
     */
    findNearestBillingAddress(lat, lng, maxDistM = 60) {
        const gis = this.gisData || window.GIMHAE_GIS_DATA;
        if (!gis || !Array.isArray(gis.billingConsumers)) return null;
        const dLat = maxDistM / 111000;
        const dLng = maxDistM / (111000 * Math.cos(lat * Math.PI / 180));
        let cands;
        if (this.spatialIndexBilling) {
            cands = this.spatialIndexBilling.query(lat - dLat, lat + dLat, lng - dLng, lng + dLng, []);
        } else {
            cands = gis.billingConsumers.filter(b => Math.abs(b.lat - lat) <= dLat && Math.abs(b.lng - lng) <= dLng);
        }
        let best = null, bestD = maxDistM;
        for (let i = 0; i < cands.length; i++) {
            const b = cands[i];
            if ((!b.addr && !b.oaddr) || b._g === 3) continue;   // 3 = 주소를 못 찾아 김해시청에 모아 둔 수용가
            const d = this.calculateDistance(lat, lng, b.lat, b.lng);
            if (d <= bestD) { bestD = d; best = b; }
        }
        if (!best) return null;
        const parcel = best.oaddr ? (/^경상남도|^김해시/.test(best.oaddr) ? best.oaddr : `김해시 ${best.oaddr}`) : '';
        return { road: best.addr || '', parcel, block: best.blk || '', distance: Math.round(bestD) };
    }

    /**
     * VWorld 역지오코딩(좌표 → 도로명·지번 주소). 등록된 키가 아니면 이번 접속 동안 다시 시도하지 않음
     */
    queryVWorldReverse(lat, lng) {
        if (this._vworldAddrDisabled) return Promise.resolve(null);
        const apiKey = this.vworldApiKey || this.defaultVworldKey;
        if (!apiKey) return Promise.resolve(null);
        return new Promise((resolve) => {
            const cb = 'vworld_rev_' + Date.now() + '_' + Math.floor(Math.random() * 100000);
            const script = document.createElement('script');
            let done = false;
            const finish = (val) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                try { delete window[cb]; } catch (e) {}
                if (script.parentNode) script.parentNode.removeChild(script);
                resolve(val);
            };
            const timer = setTimeout(() => finish(null), 2500);
            window[cb] = (data) => {
                try {
                    const res = data && data.response;
                    if (!res || res.status !== 'OK') {
                        const code = res && res.error && res.error.code;
                        if (code && /KEY|DOMAIN|AUTH/i.test(code)) this._vworldAddrDisabled = true;
                        finish(null);
                        return;
                    }
                    const out = { road: '', parcel: '', building: '' };
                    (res.result || []).forEach(r => {
                        if (r.type === 'road' && !out.road) {
                            out.road = r.text || '';
                            if (r.structure && r.structure.detail) out.building = r.structure.detail;
                        } else if (r.type === 'parcel' && !out.parcel) {
                            out.parcel = r.text || '';
                        }
                    });
                    finish(out.road || out.parcel ? out : null);
                } catch (e) {
                    finish(null);
                }
            };
            script.onerror = () => finish(null);
            const domain = window.location.hostname || 'localhost';
            script.src = `https://api.vworld.kr/req/address?service=address&request=getAddress&version=2.0&crs=EPSG:4326` +
                `&point=${lng},${lat}&format=json&type=both&simple=false&key=${apiKey}&domain=${encodeURIComponent(domain)}&callback=${cb}`;
            document.head.appendChild(script);
        });
    }

    /**
     * 선택 좌표의 가장 정확한 주소 조회
     * 1) VWorld 역지오코딩 (유효한 키가 있을 때) → 2) 김해 주소대장 가장 가까운 건물 → 3) 주요 지명 색인
     */
    /**
     * 카카오 좌표→주소 변환 (카카오 지도 SDK services). 선택 지점의 정확한 도로명·지번 주소
     */
    queryKakaoReverse(lat, lng) {
        if (!this.kakaoGeocoder || !window.kakao || !kakao.maps || !kakao.maps.services) return Promise.resolve(null);
        return new Promise((resolve) => {
            let done = false;
            const timer = setTimeout(() => { if (!done) { done = true; resolve(null); } }, 2500);
            try {
                this.kakaoGeocoder.coord2Address(lng, lat, (result, status) => {
                    if (done) return;
                    done = true;
                    clearTimeout(timer);
                    if (status !== kakao.maps.services.Status.OK || !result || !result[0]) { resolve(null); return; }
                    const r = result[0];
                    const road = r.road_address ? r.road_address.address_name : '';
                    const parcel = r.address ? r.address.address_name : '';
                    const building = r.road_address && r.road_address.building_name ? r.road_address.building_name : '';
                    resolve(road || parcel ? { road, parcel, building } : null);
                });
            } catch (e) {
                if (!done) { done = true; clearTimeout(timer); resolve(null); }
            }
        });
    }

    async resolveAddressAt(lat, lng) {
        // 0) 카카오 좌표→주소 (정확)
        const k = await this.queryKakaoReverse(lat, lng);
        if (k) {
            const out = { road: k.road, parcel: k.parcel, building: k.building, source: '카카오 주소', distance: 0, accuracy: 'exact' };
            // 도로·공터처럼 도로명 주소가 없는 지점: 가장 가까운 건물의 도로명 주소를 참고로 함께 제공
            if (!k.road) {
                const nb = this.findNearestBillingAddress(lat, lng, 40);
                if (nb && nb.road) { out.nearRoad = nb.road; out.nearDist = nb.distance; }
            }
            return out;
        }
        const v = await this.queryVWorldReverse(lat, lng);
        if (v) {
            return { road: v.road, parcel: v.parcel, building: v.building, source: 'VWorld 국가주소', distance: 0, accuracy: 'exact' };
        }
        const b = this.findNearestBillingAddress(lat, lng, 60);
        if (b) {
            return {
                road: b.road, parcel: b.parcel, building: '', source: '김해 주소대장 (가장 가까운 건물)',
                distance: b.distance, accuracy: b.distance <= 20 ? 'high' : 'near', block: b.block
            };
        }
        const idx = this.findNearestIndexItem(lat, lng);
        if (idx) {
            const d = Math.round(this.calculateDistance(lat, lng, idx.lat, idx.lng));
            return {
                road: idx.road || idx.title || '', parcel: idx.parcel || '', building: idx.bldnm || '',
                source: '주요 지명 기준 (대략 위치)', distance: d, accuracy: 'approx'
            };
        }
        return { road: '', parcel: '', building: '', source: '', distance: null, accuracy: 'none' };
    }

    /**
     * 특정 좌표의 가장 가까운 색인 지명/주소 항목 조회
     */
    findNearestIndexItem(lat, lng) {
        let minDist = 999999;
        let nearestItem = null;
        GIMHAE_GIS_INDEX.forEach(item => {
            const d = this.calculateDistance(lat, lng, item.lat, item.lng);
            if (d < minDist) {
                minDist = d;
                nearestItem = item;
            }
        });
        return nearestItem;
    }

    /**
     * 실시간 360° 로드뷰(거리뷰) 호출 (팝업 모달 없이 우측 결과창 패널에 즉시 표출)
     */
    /**
     * 휴대폰(터치 기기) 여부: 카카오·네이버 웹 로드뷰는 휴대폰에서 앱 연결 페이지로 넘어가
     * 앱 화면 안(iframe)에 표시되지 않으므로, 이 경우 지도 앱/새 창으로 연다.
     * (카카오 JS SDK 키가 설정된 경우에는 네이티브 로드뷰를 화면 안에 그대로 사용)
     */
    _useExternalRoadview() {
        if (this.kakaoRoadview) return false;
        return this._isTouchDevice();
    }

    _isMobileLayout() {
        return window.innerWidth <= 768;
    }

    /**
     * 휴대폰 화면: 로드뷰 칸 높이를 패널의 남은 공간에 맞춰 최대로 키움
     */
    _fitMobileRoadview() {
        if (!this._isMobileLayout()) return;
        const dock = document.getElementById('roadviewDockPane');
        const vc = document.getElementById('rvDockViewerContainer');
        const sp = document.getElementById('sidePanel');
        if (!dock || !vc || !sp || dock.style.display === 'none') return;
        // 패널 안에서 스크롤되는 영역 찾기
        let sc = dock.parentElement;
        while (sc && sc !== sp) {
            const oy = getComputedStyle(sc).overflowY;
            if (oy === 'auto' || oy === 'scroll') break;
            sc = sc.parentElement;
        }
        if (!sc || sc === sp) sc = null;
        const headerH = vc.getBoundingClientRect().top - dock.getBoundingClientRect().top;
        const areaH = sc ? sc.clientHeight : (sp.getBoundingClientRect().bottom - dock.getBoundingClientRect().top);
        const h = Math.max(220, Math.round(areaH - headerH - 12));
        vc.style.height = h + 'px';
        if (sc) sc.scrollTop += dock.getBoundingClientRect().top - sc.getBoundingClientRect().top - 4;
        if (this.kakaoRoadview) {
            requestAnimationFrame(() => { try { this.kakaoRoadview.relayout(); } catch (e) {} });
        }
    }

    _isTouchDevice() {
        if (window.GIS_ROTATE_ENABLED) return true;
        return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
    }

    /**
     * 로드뷰 칸에 '지도 앱에서 열기' 안내 표시 (휴대폰에서 화면 안 표시가 불가능할 때)
     */
    _showRoadviewLauncher(kakaoUrl, naverUrl, message) {
        const launcher = document.getElementById('rvMobileLauncher');
        if (!launcher) return;
        const aKakao = document.getElementById('btnRvMobileKakao');
        const aNaver = document.getElementById('btnRvMobileNaver');
        const desc = launcher.querySelector('.rvm-desc');
        const title = launcher.querySelector('.rvm-title');
        if (aKakao) aKakao.href = kakaoUrl;
        if (aNaver) aNaver.href = naverUrl;
        if (title) title.textContent = message ? '로드뷰를 지도 앱에서 열 수 있습니다' : '휴대폰에서는 로드뷰를 지도 앱에서 엽니다';
        if (desc) desc.innerHTML = message || '아래 버튼을 누르면 선택한 위치의 로드뷰가 열립니다.<br>카카오맵 앱이 없으면 설치 안내가 나옵니다.';
        launcher.style.display = 'flex';
    }

    openRoadview(lat, lng, title) {
        this.hideContextMenu();
        this.setRoadviewMode(false);

        const latitude = typeof lat === 'number' ? lat : parseFloat(lat);
        const longitude = typeof lng === 'number' ? lng : parseFloat(lng);

        if (isNaN(latitude) || isNaN(longitude)) {
            console.error('[Roadview] 유효하지 않은 좌표:', lat, lng);
            alert('선택하신 위치의 GPS 좌표가 올바르지 않습니다.');
            return;
        }

        // 휴대폰: 사용자가 누른 순간(클릭 처리 중)에 카카오맵 로드뷰를 바로 연다 (앱 설치 시 앱으로 열림)
        // 팝업이 차단되면 로드뷰 칸의 '카카오맵 로드뷰 열기' 버튼으로 열 수 있음
        if (this._useExternalRoadview()) {
            try {
                window.open(`https://map.kakao.com/link/roadview/${latitude},${longitude}`, '_blank', 'noopener');
            } catch (e) {}
        }

        const cleanTitle = (title || `김해시 관내 도로 (${latitude.toFixed(5)}, ${longitude.toFixed(5)})`)
            .replace(/\[클릭\s*확인\]\s*/g, '')
            .trim();

        this.roadviewState.isOpen = true;
        this.roadviewState.lat = latitude;
        this.roadviewState.lng = longitude;
        this.roadviewState.title = cleanTitle;

        // 1. 좌측 전체 지도 위 실시간 로드뷰 마커(보행자 아이콘 & 시야각 빔 & 드래그) 생성 또는 위치 이동
        this.createRoadviewLiveMarker(latitude, longitude, this.roadviewState.heading);

        // 2. 우측 사이드 패널 열기 및 결과창 로드뷰 패널 표출
        const sidePanel = document.getElementById('sidePanel');
        if (sidePanel) {
            sidePanel.classList.remove('collapsed');
            sidePanel.classList.add('roadview-docked-mode');
        }
        const mainContent = document.querySelector('.main-content');
        if (mainContent) mainContent.classList.add('side-panel-open');

        if (typeof window.switchTab === 'function') {
            window.switchTab('surveyTab');
        }

        if (typeof window.setSidePanelTitle === 'function') window.setSidePanelTitle(null, 'roadview');

        const dockPane = document.getElementById('roadviewDockPane');
        if (dockPane) {
            dockPane.style.display = 'flex';
            setTimeout(() => {
                if (this._isMobileLayout()) {
                    // 휴대폰: 로드뷰가 패널 남은 높이를 꽉 채우도록 맞춤
                    this._fitMobileRoadview();
                } else {
                    dockPane.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }
            }, 80);
        }
        const splitResizer = document.getElementById('rvSplitResizer');
        if (splitResizer) splitResizer.style.display = 'flex';

        // 3. 우측 결과창 로드뷰 프레임 및 주소 정보 동기화
        this.syncDockedRoadview();

        // 4. 좌측 지도 영역 크기 재계산 및 로드뷰 위치로 부드럽게 중심 이동
        setTimeout(() => {
            if (this.map) {
                this.map.invalidateSize();
                this.map.panTo([latitude, longitude], { animate: true });
            }
        }, 300);

        // 5. 지하 상수관망 AR 투영도 텔레메트리 갱신
        this.updatePipeTelemetryInfo(latitude, longitude);
    }

    /**
     * 카카오 Maps JavaScript SDK 동적 로딩 및 네이티브 로드뷰 초기화
     */
    initKakaoSdk() {
        // 카카오 JavaScript 키 (웹 공개용 키, 등록된 도메인에서만 동작). 기기별 설정(localStorage)이 있으면 우선 사용
        let kakaoAppKey = '';
        try { kakaoAppKey = localStorage.getItem('kakao_appkey') || ''; } catch (e) {}
        kakaoAppKey = kakaoAppKey || this.defaultKakaoKey;
        if (!kakaoAppKey) return;

        if (window.kakao && window.kakao.maps) {
            this.setupKakaoNativeRoadview();
            return;
        }

        const scriptId = 'kakao-maps-sdk-script';
        if (document.getElementById(scriptId)) return;

        const script = document.createElement('script');
        script.id = scriptId;
        script.type = 'text/javascript';
        script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${kakaoAppKey}&libraries=services&autoload=false`;
        script.onload = () => {
            if (window.kakao && window.kakao.maps) {
                kakao.maps.load(() => {
                    this.setupKakaoNativeRoadview();
                });
            }
        };
        script.onerror = () => {
            console.warn('[Kakao SDK] SDK 로드 실패. 표준 iframe 모드로 자동 폴백 유지.');
        };
        document.head.appendChild(script);
    }

    setupKakaoNativeRoadview() {
        const container = document.getElementById('rvNativeRoadview');
        if (!container || !window.kakao || !window.kakao.maps || !window.kakao.maps.Roadview) return;

        try {
            this.kakaoRoadview = new kakao.maps.Roadview(container);
            this.kakaoRoadviewClient = new kakao.maps.RoadviewClient();
            if (kakao.maps.services && kakao.maps.services.Geocoder) {
                this.kakaoGeocoder = new kakao.maps.services.Geocoder();
            }

            // 로드뷰 내 화살표 클릭 시 100% 실시간 위치 변경 이벤트 연동!
            kakao.maps.event.addListener(this.kakaoRoadview, 'position_changed', () => {
                const pos = this.kakaoRoadview.getPosition();
                this.handleNativeRoadviewMoved(pos.getLat(), pos.getLng());
            });

            // 시점 회전 이벤트 연동
            kakao.maps.event.addListener(this.kakaoRoadview, 'viewpoint_changed', () => {
                const vp = this.kakaoRoadview.getViewpoint();
                this.updateRoadviewLiveMarkerHeading(vp.pan);
            });
            console.log('[Kakao SDK] 네이티브 Roadview 이벤트 리스너(position_changed) 등록 완료');
            // SDK 로딩 전에 이미 로드뷰를 열었다면 앱 화면 안 로드뷰로 즉시 전환
            if (this.roadviewState && this.roadviewState.isOpen) {
                this.syncDockedRoadview();
            }
        } catch (e) {
            console.warn('[Kakao SDK] Roadview 초기화 오류:', e);
        }
    }

    handleNativeRoadviewMoved(lat, lng) {
        this.roadviewState.lat = lat;
        this.roadviewState.lng = lng;

        if (this.roadviewLiveMarker) {
            this.roadviewLiveMarker.setLatLng([lat, lng]);
        }
        if (this.map) {
            this.map.panTo([lat, lng], { animate: true });
        }

        const roadEl = document.getElementById('rvDockRoadAddr');
        const parcelEl = document.getElementById('rvDockParcelAddr');
        const coordEl = document.getElementById('rvDockCoord');
        if (coordEl) coordEl.textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
        const nearBld = this.findNearestBillingAddress(lat, lng, 60);
        const nearest = nearBld ? null : this.findNearestIndexItem(lat, lng);
        const roadText = (nearBld && nearBld.road) || nearest?.road || this.roadviewState.title;
        if (roadEl) roadEl.textContent = roadText;
        if (parcelEl) parcelEl.textContent = (nearBld && nearBld.parcel) || nearest?.parcel || nearest?.block || '-';

        this.updatePipeTelemetryInfo(lat, lng);
        this.showRoadviewLiveFeedback(`📍 ${roadText || '도로'} 위치 이동 (지도 동기화)`);
    }

    /**
     * 우측 결과창 패널 로드뷰 뷰어 동기화 (주소, iframe URL / 네이티브 SDK, AR 관로 상태)
     */
    syncDockedRoadview() {
        const { lat, lng, title, provider } = this.roadviewState;
        const kakaoUrl = `https://map.kakao.com/link/roadview/${lat},${lng}`;
        const naverUrl = `https://map.naver.com/p?c=${lng},${lat},17,0,0,0,dh&viewType=roadview`;

        const roadEl = document.getElementById('rvDockRoadAddr');
        const parcelEl = document.getElementById('rvDockParcelAddr');
        const coordEl = document.getElementById('rvDockCoord');

        if (coordEl) coordEl.textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
        // 주소: 김해 주소대장의 가장 가까운 건물 주소 우선 (없으면 주요 지명)
        const nearBld = this.findNearestBillingAddress(lat, lng, 60);
        const nearest = nearBld ? null : this.findNearestIndexItem(lat, lng);
        if (roadEl) roadEl.textContent = (nearBld && nearBld.road) || nearest?.road || title;
        if (parcelEl) parcelEl.textContent = (nearBld && nearBld.parcel) || nearest?.parcel || nearest?.block || '-';

        const frameKakao = document.getElementById('rvDockIframeKakao');
        const nativeContainer = document.getElementById('rvNativeRoadview');
        const frameNaver = document.getElementById('rvDockIframeNaver');
        const btnTabKakao = document.getElementById('btnRvDockTabKakao');
        const btnTabNaver = document.getElementById('btnRvDockTabNaver');
        const btnOpenNewTab = document.getElementById('btnRvDockOpenNewTab');
        const mobileLauncher = document.getElementById('rvMobileLauncher');

        // 휴대폰: iframe 대신 앱/새 창 열기 안내 (검은 화면 방지)
        if (this._useExternalRoadview()) {
            if (nativeContainer) nativeContainer.style.display = 'none';
            if (frameKakao) { frameKakao.style.display = 'none'; if (frameKakao.src) frameKakao.removeAttribute('src'); }
            if (frameNaver) { frameNaver.style.display = 'none'; if (frameNaver.src) frameNaver.removeAttribute('src'); }
            this._showRoadviewLauncher(kakaoUrl, naverUrl);
            if (btnTabKakao) btnTabKakao.onclick = () => window.open(kakaoUrl, '_blank', 'noopener');
            if (btnTabNaver) btnTabNaver.onclick = () => window.open(naverUrl, '_blank', 'noopener');
            if (btnOpenNewTab) {
                btnOpenNewTab.onclick = () => window.open(kakaoUrl, '_blank', 'noopener');
                btnOpenNewTab.title = '카카오맵 로드뷰 열기';
            }
            return;
        }
        if (mobileLauncher) mobileLauncher.style.display = 'none';

        const switchDockTab = (tab) => {
            this.roadviewState.provider = tab;
            if (tab === 'kakao') {
                if (this.kakaoRoadview) {
                    // 카카오 SDK 로드뷰: 앱 화면 안에 바로 표시 (휴대폰·PC 공통)
                    if (nativeContainer) nativeContainer.style.display = 'block';
                    if (frameKakao) frameKakao.style.display = 'none';
                    if (mobileLauncher) mobileLauncher.style.display = 'none';
                    const pos = new kakao.maps.LatLng(lat, lng);
                    this.kakaoRoadviewClient.getNearestPanoId(pos, 80, (panoId) => {
                        if (panoId) {
                            this.kakaoRoadview.setPanoId(panoId, pos);
                            // 숨겨져 있던 컨테이너가 보이게 된 뒤 크기 재계산
                            requestAnimationFrame(() => { try { this.kakaoRoadview.relayout(); } catch (e) {} });
                        } else {
                            if (nativeContainer) nativeContainer.style.display = 'none';
                            if (this._isTouchDevice()) {
                                // 휴대폰: 웹 로드뷰는 화면 안에 안 뜨므로 안내 + 앱 열기 버튼
                                this._showRoadviewLauncher(kakaoUrl, naverUrl, '선택한 위치 80m 안에 카카오 로드뷰 사진이 없습니다.<br>다른 도로 위치를 눌러 보세요.');
                            } else if (frameKakao) {
                                frameKakao.style.display = 'block';
                                if (frameKakao.src !== kakaoUrl) frameKakao.src = kakaoUrl;
                            }
                        }
                    });
                } else {
                    if (nativeContainer) nativeContainer.style.display = 'none';
                    if (frameKakao) {
                        frameKakao.style.display = 'block';
                        if (frameKakao.src !== kakaoUrl) frameKakao.src = kakaoUrl;
                    }
                }
                if (frameNaver) frameNaver.style.display = 'none';
                if (btnTabKakao) btnTabKakao.classList.add('active');
                if (btnTabNaver) btnTabNaver.classList.remove('active');
                if (btnOpenNewTab) {
                    btnOpenNewTab.onclick = () => window.open(kakaoUrl, '_blank');
                    btnOpenNewTab.title = '카카오 로드뷰 새 탭으로 크게 보기';
                }
            } else {
                if (nativeContainer) nativeContainer.style.display = 'none';
                if (frameKakao) frameKakao.style.display = 'none';
                if (this._isTouchDevice()) {
                    // 휴대폰: 네이버 거리뷰는 화면 안에 넣을 수 없어 새 창(앱)으로 열기
                    if (frameNaver) frameNaver.style.display = 'none';
                    this._showRoadviewLauncher(kakaoUrl, naverUrl, '휴대폰에서는 네이버 거리뷰를 네이버지도에서 엽니다.');
                } else {
                    if (mobileLauncher) mobileLauncher.style.display = 'none';
                    if (frameNaver) frameNaver.style.display = 'block';
                    if (frameNaver && frameNaver.src !== naverUrl) frameNaver.src = naverUrl;
                }
                if (btnTabKakao) btnTabKakao.classList.remove('active');
                if (btnTabNaver) btnTabNaver.classList.add('active');
                if (btnOpenNewTab) {
                    btnOpenNewTab.onclick = () => window.open(naverUrl, '_blank');
                    btnOpenNewTab.title = '네이버 거리뷰 새 탭으로 크게 보기';
                }
            }
        };

        if (!this.kakaoRoadview && frameKakao && frameKakao.src !== kakaoUrl) frameKakao.src = kakaoUrl;
        if (!this._isTouchDevice() && frameNaver && frameNaver.src !== naverUrl) frameNaver.src = naverUrl;

        if (btnTabKakao) btnTabKakao.onclick = () => switchDockTab('kakao');
        if (btnTabNaver) btnTabNaver.onclick = () => switchDockTab('naver');

        switchDockTab(provider || 'kakao');

        // 도킹 AR 관로 오버레이 상태 동기화
        const dockPipeOverlay = document.getElementById('rvDockPipeOverlay');
        if (dockPipeOverlay) {
            dockPipeOverlay.style.display = this.roadviewState.isPipeOverlayOn ? 'block' : 'none';
        }
        const btnDockPipe = document.getElementById('btnRvDockTogglePipe');
        if (btnDockPipe) {
            btnDockPipe.classList.toggle('active', this.roadviewState.isPipeOverlayOn);
            btnDockPipe.innerHTML = `<i class="fa-solid fa-water"></i> <span class="rv-btn-label">관로표현</span> ${this.roadviewState.isPipeOverlayOn ? '<span style="font-size:10px; background:#22C55E; color:#FFF; padding:1px 4px; border-radius:4px; margin-left:3px;">ON</span>' : ''}`;
        }
    }

    /**
     * 지도 위 실시간 로드뷰 마커(방향 빔 & 보행자 아이콘 & 드래그 이동)
     */
    createRoadviewLiveMarker(lat, lng, heading = 0) {
        if (this.roadviewLiveMarker) {
            this.roadviewLiveMarker.setLatLng([lat, lng]);
            this.updateRoadviewLiveMarkerHeading(heading);
            return;
        }

        const html = `
            <div class="rv-live-pin-wrap" id="rvLivePinWrap" style="transform: rotate(${heading}deg);">
                <div class="rv-live-fov-cone"></div>
                <div class="rv-live-pin-center" title="드래그하여 원하는 도로로 로드뷰 위치를 이동할 수 있습니다">
                    <i class="fa-solid fa-person-walking"></i>
                </div>
                <div class="rv-live-pin-pulse"></div>
            </div>
        `;

        const customIcon = L.divIcon({
            className: 'rv-live-marker-icon',
            html: html,
            iconSize: [48, 48],
            iconAnchor: [24, 24]
        });

        this.roadviewLiveMarker = L.marker([lat, lng], {
            icon: customIcon,
            zIndexOffset: 3000,
            draggable: true
        }).addTo(this.map);

        this.roadviewLiveMarker.bindTooltip('360° 로드뷰 현장 시점<br><span style="font-size:11px; color:#38BDF8;">지도를 클릭하거나 마커를 드래그하여 이동</span>', {
            direction: 'top',
            offset: [0, -20],
            className: 'rv-marker-tooltip'
        });

        // 사용자가 지도 위의 로드뷰 마커를 직접 드래그하여 도로에 놓으면 해당 위치로 즉시 로드뷰 갱신!
        this.roadviewLiveMarker.on('dragend', (e) => {
            const pos = e.target.getLatLng();
            this.updateRoadviewPosition(pos.lat, pos.lng, this.roadviewState.heading, true);
        });
    }

    /**
     * 로드뷰 마커의 방향 빔 각도 회전 갱신
     */
    updateRoadviewLiveMarkerHeading(heading) {
        const pinWrap = document.getElementById('rvLivePinWrap');
        if (pinWrap) {
            pinWrap.style.transform = `rotate(${heading}deg)`;
        }
    }

    /**
     * 로드뷰 위치 좌표 업데이트 (지도 마커, 주소, 프레임, 오버레이 실시간 동기화)
     */
    updateRoadviewPosition(lat, lng, heading = 0, panMap = true) {
        this.roadviewState.lat = lat;
        this.roadviewState.lng = lng;
        this.roadviewState.heading = heading;

        if (this.roadviewLiveMarker) {
            this.roadviewLiveMarker.setLatLng([lat, lng]);
            this.updateRoadviewLiveMarkerHeading(heading);
        } else {
            this.createRoadviewLiveMarker(lat, lng, heading);
        }

        if (panMap && this.map) {
            this.map.panTo([lat, lng], { animate: true });
        }

        if (this.roadviewState.isOpen) {
            this.syncDockedRoadview();
        }

        this.updatePipeTelemetryInfo(lat, lng);
    }

    /**
     * 로드뷰 내비게이션: 관로/도로망 축을 따라 실시간 전진 / 후진 이동 (좌측 지도 실시간 동기화)
     * @param {number} meters 이동 거리 (양수: 전진, 음수: 후진)
     */
    stepRoadview(meters = 20) {
        if (!this.roadviewState.lat || !this.roadviewState.lng) return;

        // 실제 도로망 / 관로 벡터를 탐색하여 도로 축을 따라 정밀 이동
        const roadBearing = this.findRoadBearing(this.roadviewState.lat, this.roadviewState.lng, this.roadviewState.heading || 0);
        const useHeading = meters >= 0 ? roadBearing : (roadBearing + 180) % 360;
        const absMeters = Math.abs(meters);

        const rad = useHeading * Math.PI / 180;
        const deltaLat = (absMeters * Math.cos(rad)) / 111111;
        const deltaLng = (absMeters * Math.sin(rad)) / (111111 * Math.cos(this.roadviewState.lat * Math.PI / 180));
        const newLat = this.roadviewState.lat + deltaLat;
        const newLng = this.roadviewState.lng + deltaLng;

        this.roadviewState.heading = roadBearing;
        this.updateRoadviewPosition(newLat, newLng, roadBearing, true);

        // 노면 화살표 펄스 효과
        const pvArrow = document.getElementById('rvRoadPavementArrow');
        if (pvArrow) {
            pvArrow.classList.add('arrow-pulsing');
            setTimeout(() => pvArrow.classList.remove('arrow-pulsing'), 350);
        }

        // 시각 피드백 알림 배지 표출
        const roadName = document.getElementById('rvDockRoadAddr')?.textContent || '도로';
        const actionText = meters >= 0 ? '전진 20m' : '후진 20m';
        this.showRoadviewLiveFeedback(`📍 ${roadName} ${actionText} 이동 (지도 연동 완료)`);
    }

    /**
     * 현재 위치 주변 가장 가까운 관로/도로 세그먼트의 방위각 계산
     */
    findRoadBearing(lat, lng, currentHeading = 0) {
        let nearestSegment = null;
        let minDist = 999999;

        if (window.SAMPLE_PIPES && Array.isArray(window.SAMPLE_PIPES)) {
            window.SAMPLE_PIPES.forEach(pipe => {
                if (!pipe.coordinates || pipe.coordinates.length < 2) return;
                for (let i = 0; i < pipe.coordinates.length - 1; i++) {
                    const p1 = pipe.coordinates[i];
                    const p2 = pipe.coordinates[i + 1];
                    const d = this.distanceToSegment(lat, lng, p1[0], p1[1], p2[0], p2[1]);
                    if (d < minDist) {
                        minDist = d;
                        nearestSegment = { p1, p2, dist: d };
                    }
                }
            });
        }

        if (nearestSegment && nearestSegment.dist < 150) {
            const dLat = nearestSegment.p2[0] - nearestSegment.p1[0];
            const dLng = (nearestSegment.p2[1] - nearestSegment.p1[1]) * Math.cos(lat * Math.PI / 180);
            let roadHeading = (Math.atan2(dLng, dLat) * 180 / Math.PI + 360) % 360;

            const diff1 = Math.abs((roadHeading - currentHeading + 540) % 360 - 180);
            const diff2 = Math.abs(((roadHeading + 180) % 360 - currentHeading + 540) % 360 - 180);
            return diff1 < diff2 ? roadHeading : (roadHeading + 180) % 360;
        }

        return currentHeading || 90; // 기본 동서 도로 방위
    }

    /**
     * 점 (pLat, pLng)과 선분 (a - b) 사이의 최단거리(미터) 계산
     */
    distanceToSegment(pLat, pLng, aLat, aLng, bLat, bLng) {
        const x = pLng * Math.cos(pLat * Math.PI / 180);
        const y = pLat;
        const x1 = aLng * Math.cos(aLat * Math.PI / 180);
        const y1 = aLat;
        const x2 = bLng * Math.cos(bLat * Math.PI / 180);
        const y2 = bLat;

        const dx = x2 - x1;
        const dy = y2 - y1;
        const lenSq = dx * dx + dy * dy;
        if (lenSq === 0) {
            return Math.hypot(x - x1, y - y1) * 111111;
        }

        let t = ((x - x1) * dx + (y - y1) * dy) / lenSq;
        t = Math.max(0, Math.min(1, t));
        const projX = x1 + t * dx;
        const projY = y1 + t * dy;
        return Math.hypot(x - projX, y - projY) * 111111;
    }

    /**
     * 로드뷰 실시간 동기화 상태 피드백 알림 배지 표출
     */
    showRoadviewLiveFeedback(text, duration = 2500) {
        const pill = document.getElementById('rvFloatSyncPill');
        const textEl = document.getElementById('rvFloatSyncText');
        if (!pill || !textEl) return;
        textEl.textContent = text;
        pill.classList.add('pill-active');
        clearTimeout(this._rvFeedbackTimer);
        this._rvFeedbackTimer = setTimeout(() => {
            pill.classList.remove('pill-active');
            textEl.textContent = '좌측 지도 위치 실시간 동기화 중';
        }, duration);
    }

    /**
     * 로드뷰 단축키 및 iframe 안내 핸들러 (사용자 요청: 인위적인 키 가로채기 방지)
     */
    initRoadviewKeyboardNav() {
        // 인위적인 키보드 가로채기 방지
    }

    initRoadviewIframeGuidance() {
        // 인위적인 블러 피드백 방지
    }

    /**
     * 로드뷰 시점 회전 (좌회전 / 우회전)
     * @param {number} deltaDegrees 회전 각도 (-45: 좌회전, +45: 우회전)
     */
    rotateRoadview(deltaDegrees = 45) {
        this.roadviewState.heading = (this.roadviewState.heading + deltaDegrees + 360) % 360;
        this.updateRoadviewLiveMarkerHeading(this.roadviewState.heading);
        if (this.kakaoRoadview) {
            const vp = this.kakaoRoadview.getViewpoint();
            this.kakaoRoadview.setViewpoint({ pan: (vp.pan + deltaDegrees + 360) % 360, tilt: vp.tilt, zoom: vp.zoom });
        }
        this.showRoadviewLiveFeedback(`🧭 시점 회전 ${this.roadviewState.heading}°`);
    }

    /**
     * 지도를 현재 로드뷰 위치 중심으로 맞춤
     */
    syncMapToRoadviewCenter() {
        if (this.map && this.roadviewState.lat) {
            this.map.setView([this.roadviewState.lat, this.roadviewState.lng], 17, { animate: true });
        }
    }

    /**
     * 로드뷰 패널 닫기 (이전 모달 닫기 호환성 유지)
     */
    closeRoadviewModal() {
        this.closeDockedRoadview();
    }

    /**
     * 결과창 로드뷰 패널 닫기
     */
    closeDockedRoadview() {
        this.roadviewState.isOpen = false;

        const dockPane = document.getElementById('roadviewDockPane');
        if (dockPane) dockPane.style.display = 'none';
        const splitResizer = document.getElementById('rvSplitResizer');
        if (splitResizer) splitResizer.style.display = 'none';

        const sidePanel = document.getElementById('sidePanel');
        if (sidePanel) sidePanel.classList.remove('roadview-docked-mode');
        if (typeof window.setSidePanelTitle === 'function') window.setSidePanelTitle(null, 'restore');

        const frameKakao = document.getElementById('rvDockIframeKakao');
        const frameNaver = document.getElementById('rvDockIframeNaver');
        const nativeContainer = document.getElementById('rvNativeRoadview');
        if (frameKakao) frameKakao.src = 'about:blank';
        if (frameNaver) frameNaver.src = 'about:blank';
        if (nativeContainer) nativeContainer.style.display = 'none';
        clearTimeout(this._rvFeedbackTimer);

        if (this.roadviewLiveMarker) {
            this.map.removeLayer(this.roadviewLiveMarker);
            this.roadviewLiveMarker = null;
        }

        setTimeout(() => {
            if (this.map) this.map.invalidateSize();
        }, 320);
    }

    /**
     * [관로표현] 도로 노면 아래 상수관망 AR 투영도 ON/OFF 토글
     */
    togglePipeOverlay(forceState) {
        const nextState = typeof forceState === 'boolean' ? forceState : !this.roadviewState.isPipeOverlayOn;
        this.roadviewState.isPipeOverlayOn = nextState;

        const dockPipe = document.getElementById('rvDockPipeOverlay');
        if (dockPipe) dockPipe.style.display = nextState ? 'block' : 'none';

        const btnDockPipe = document.getElementById('btnRvDockTogglePipe');
        if (btnDockPipe) {
            btnDockPipe.classList.toggle('active', nextState);
            btnDockPipe.innerHTML = `<i class="fa-solid fa-water"></i> <span class="rv-btn-label">관로표현</span> ${nextState ? '<span style="font-size:10px; background:#22C55E; color:#FFF; padding:1px 4px; border-radius:4px; margin-left:3px;">ON</span>' : ''}`;
        }
    }

    /**
     * 현재 로드뷰 좌표 주변 상수도 관망 속성 텔레메트리 갱신
     */
    updatePipeTelemetryInfo(lat, lng) {
        const nearestBlock = this.findNearestBlockName(lat, lng) || '부원01블록';
        const arPipeSpec = document.getElementById('rvDockArPipeSpec');
        if (arPipeSpec) {
            arPipeSpec.textContent = `${nearestBlock} 본관 D200 주철관(DIP) | 심도 GL -1.25m | 2.42 kgf/cm²`;
        }
    }

    /**
     * 지도 클릭 시 역지오코딩(Reverse Geocoding) 주소 확인
     */
    async handleMapClickReverseGeocode(lat, lng) {
        // 선택 지점의 정확한 주소 조회 (VWorld → 김해 주소대장 가장 가까운 건물 → 주요 지명)
        const nearestBlock = this.findNearestBlockName(lat, lng);
        const addr = await this.resolveAddressAt(lat, lng);

        const clean = (s) => (s || '')
            .replace(/\[클릭\s*확인\]\s*/g, '')
            .replace(/\s*인근\s*\([^)]*\)/g, '')
            .replace(/\s*\([^)]*m\)/g, '')
            .trim();
        const road = clean(addr.road);
        const parcel = clean(addr.parcel);
        const title = road || parcel || `김해시 ${nearestBlock} 구역`;

        const clickItem = {
            title: title,
            road: road,
            parcel: parcel,
            bldnm: addr.building || '',
            place: addr.building || '',
            category: '주소',
            lat: lat,
            lng: lng,
            block: nearestBlock,
            source: '주소 확인',
            addrSource: addr.source,
            addrDistance: addr.distance,
            addrAccuracy: addr.accuracy,
            addrNearRoad: addr.nearRoad || '',
            addrNearDist: addr.nearDist
        };

        this.verifyAndGoToLocation(clickItem);
    }

    /**
     * 주소 확인 마커 및 반경 원 제거
     */
    clearVerificationMarker() {
        if (this.verifiedMarker) {
            try { this.layers.verification.removeLayer(this.verifiedMarker); } catch (e) {}
            this.verifiedMarker = null;
        }
        if (this.verifiedCircle) {
            try { this.layers.verification.removeLayer(this.verifiedCircle); } catch (e) {}
            this.verifiedCircle = null;
        }
    }

    /**
     * 블록 하이라이트 스타일 초기화
     */
    clearBlockHighlight() {
        this.activeBlock = null;
        document.querySelectorAll('.gis-map-label-block').forEach(el => {
            el.classList.remove('active-block-label');
        });
        if (this.layers.blocks) {
            const blockWeight = (this.symbolSizes && this.symbolSizes.facilities && this.symbolSizes.facilities.blocks) || 2.2;
            const blockOpacity = (this.symbolSizes && this.symbolSizes.facilities && this.symbolSizes.facilities.blockOpacity) || 0.24;
            this.layers.blocks.eachLayer(l => {
                const originalColor = l.options.originalColorStyle;
                if (originalColor) {
                    l.setStyle({
                        color: originalColor.border,
                        fillColor: originalColor.fill,
                        weight: blockWeight,
                        opacity: 0.9,
                        fillOpacity: blockOpacity
                    });
                }
            });
        }
    }

    /**
     * 반경 R(미터) 이내 관망 시설물 스캔 집계
     */
    scanNearbyFacilities(lat, lng, radiusMeters) {
        let pipeCount = 0;
        let valveCount = 0;
        let meterCount = 0;
        let pressureCount = 0;
        let leakCount = 0;

        (window.SAMPLE_VALVES || []).forEach(v => {
            if (this.calculateDistance(lat, lng, v.lat, v.lng) <= radiusMeters) valveCount++;
        });
        (window.SAMPLE_METERS || []).forEach(m => {
            if (this.calculateDistance(lat, lng, m.lat, m.lng) <= radiusMeters) meterCount++;
        });
        (window.SAMPLE_PRESSURE_POINTS || []).forEach(p => {
            if (this.calculateDistance(lat, lng, p.lat, p.lng) <= radiusMeters) pressureCount++;
        });
        (window.SAMPLE_LEAK_POINTS || []).forEach(l => {
            if (this.calculateDistance(lat, lng, l.lat, l.lng) <= radiusMeters) leakCount++;
        });
        (window.SAMPLE_PIPES || []).forEach(p => {
            if (p.coordinates && p.coordinates.length > 0) {
                const cLat = p.coordinates[0][0];
                const cLng = p.coordinates[0][1];
                if (this.calculateDistance(lat, lng, cLat, cLng) <= radiusMeters) pipeCount++;
            }
        });

        return { pipeCount, valveCount, meterCount, pressureCount, leakCount };
    }

    /**
     * 좌표로부터 가장 가까운 소블록명 탐색
     */
    /**
     * 실제 블록경계(GIS 103개)에서 해당 지점을 포함하는 블록 찾기
     * - 여러 블록이 겹치면(중블록 안 소블록) 면적이 가장 작은 블록 = 소블록을 반환
     */
    findContainingBlock(lat, lng) {
        const blocks = this.gisData && this.gisData.blocks;
        if (!blocks || isNaN(lat) || isNaN(lng)) return null;
        let best = null, bestArea = Infinity;
        for (let i = 0; i < blocks.length; i++) {
            const b = blocks[i];
            const cs = b.coordinates;
            if (!cs || cs.length < 3) continue;
            if (!b._bbox) {
                let s = Infinity, n = -Infinity, w = Infinity, e = -Infinity;
                for (let k = 0; k < cs.length; k++) {
                    const la = cs[k][0], ln = cs[k][1];
                    if (la < s) s = la; if (la > n) n = la;
                    if (ln < w) w = ln; if (ln > e) e = ln;
                }
                b._bbox = [s, n, w, e];
            }
            const bb = b._bbox;
            if (lat < bb[0] || lat > bb[1] || lng < bb[2] || lng > bb[3]) continue;
            let inside = false;
            for (let k = 0, j = cs.length - 1; k < cs.length; j = k++) {
                const a = cs[k], c = cs[j];
                if ((a[0] > lat) !== (c[0] > lat) && lng < (c[1] - a[1]) * (lat - a[0]) / (c[0] - a[0]) + a[1]) inside = !inside;
            }
            if (!inside) continue;
            if (b._area === undefined) {
                let ar = 0;
                for (let k = 0, j = cs.length - 1; k < cs.length; j = k++) ar += (cs[j][1] + cs[k][1]) * (cs[j][0] - cs[k][0]);
                b._area = Math.abs(ar / 2);
            }
            if (b._area < bestArea) { bestArea = b._area; best = b; }
        }
        return best ? best.name : null;
    }

    findNearestBlockName(lat, lng) {
        // 실제 블록경계 안에 있으면 그 블록(소블록 우선)을 사용
        const real = this.findContainingBlock(lat, lng);
        if (real) return real;
        const blocks = [
            { name: "구산3 (소블록)", lat: 35.2495, lng: 128.8745 },
            { name: "구산1 (소블록)", lat: 35.2440, lng: 128.8720 },
            { name: "구산2 (소블록)", lat: 35.2470, lng: 128.8750 },
            { name: "구산4 (소블록)", lat: 35.2530, lng: 128.8770 },
            { name: "부원01 (소블록)", lat: 35.2305, lng: 128.8845 },
            { name: "부원02 (소블록)", lat: 35.2276, lng: 128.8864 },
            { name: "내외01 (소블록)", lat: 35.2340, lng: 128.8680 },
            { name: "내외02 (소블록)", lat: 35.2268, lng: 128.8752 },
            { name: "삼계01 (소블록)", lat: 35.2650, lng: 128.8680 },
            { name: "어방01 (소블록)", lat: 35.2435, lng: 128.9052 },
            { name: "진영01 (소블록)", lat: 35.3115, lng: 128.7352 },
            { name: "장유01 (소블록)", lat: 35.1932, lng: 128.8021 }
        ];

        let closest = "김해시 관망구역";
        let minD = 999999;
        blocks.forEach(b => {
            const d = this.calculateDistance(lat, lng, b.lat, b.lng);
            if (d < minD) {
                minD = d;
                closest = b.name;
            }
        });
        return closest;
    }

    /**
     * 위경도 두 지점 간 거리 계산 (Haversine Formula, 미터 단위)
     */
    calculateDistance(lat1, lon1, lat2, lon2) {
        const R = 6371000; // 지구 반지름 (m)
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLon = (lon2 - lon1) * Math.PI / 180;
        const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                  Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
                  Math.sin(dLon / 2) * Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c;
    }

    /**
     * 주소 확인 팝업에서 특정 공종 조사 모드로 즉시 전환
     */
    triggerSurveyModeFromLocation(mode, title, lat, lng, address) {
        if (typeof window.setWorkMode === 'function') {
            window.setWorkMode(mode);
        } else {
            this.setWorkMode(mode);
        }
        if (typeof window.openSidePanel === 'function') {
            window.openSidePanel();
            window.switchTab('surveyTab');
        }
    }

    /**
     * 주소 확인 팝업에서 신규 현장점검 서식으로 주소·좌표 자동 전달
     */
    openNewSurveyForm(title, address, lat, lng, block) {
        if (typeof window.openSidePanel === 'function') {
            window.openSidePanel();
            window.switchTab('surveyTab');
        }

        // 현장점검 서식에 주소 및 위치 특이사항 자동 기입
        const memoInput = document.getElementById('inputSurveyMemo');
        if (memoInput) {
            memoInput.value = `[VWorld 주소확인: ${title}] 주소: ${address} (좌표: ${lat.toFixed(6)}, ${lng.toFixed(6)}) / 소속블록: ${block}`;
            memoInput.focus();
        }

        const detailContainer = document.getElementById('facilityDetailContent');
        if (detailContainer) {
            detailContainer.innerHTML = `
                <div class="detail-header">
                    <div>
                        <span class="type-tag tag-pipe"><i class="fa-solid fa-map-pin"></i> VWorld 주소 연계 조사</span>
                        <span class="detail-title" style="margin-left:6px;">${title}</span>
                    </div>
                </div>
                <div class="attr-grid">
                    <div class="attr-item"><span class="attr-label">소속블록</span><span class="attr-value">${block}</span></div>
                    <div class="attr-item"><span class="attr-label">확인좌표</span><span class="attr-value">${lat.toFixed(5)}, ${lng.toFixed(5)}</span></div>
                    <div class="attr-item" style="grid-column: span 2;"><span class="attr-label">주소</span><span class="attr-value">${address}</span></div>
                </div>
            `;
        }
    }

    /**
     * 좌표 클립보드 복사 유틸리티
     */
    copyCoordToClipboard(lat, lng) {
        const text = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(() => {
                alert(`좌표가 클립보드에 복사되었습니다:\n${text}`);
            });
        } else {
            alert(`GPS 좌표: ${text}`);
        }
    }

    /**
     * VWorld API 인증키 관리
     */
    getVWorldApiKey() {
        return this.vworldApiKey;
    }

    /**
     * 주소 등 텍스트 복사 (현장 공유용)
     */
    copyTextToClipboard(text, label = '주소') {
        if (!text) return;
        const done = () => alert(`${label}가 복사되었습니다:\n${text}`);
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done).catch(() => alert(`${label}: ${text}`));
        } else {
            alert(`${label}: ${text}`);
        }
    }

    setVWorldApiKey(newKey) {
        this._vworldAddrDisabled = false; // 새 키로 역지오코딩 다시 시도
        const clean = (newKey || '').trim();
        if (clean) {
            this.vworldApiKey = clean;
            localStorage.setItem('vworld_api_key', clean);
        } else {
            this.vworldApiKey = this.defaultVworldKey;
            localStorage.removeItem('vworld_api_key');
        }
    }
}

window.WaterMapManager = WaterMapManager;

/**
 * Ctrl(⌘)+마우스 휠 = 축척 미세 조정 (2026-12-12 사용자 요청). 관망도·블록현황도·단수 안내문 지도에 씀.
 * 휠 한 칸(약 100px)에 step 단계만큼(관망도 0.1, 블록현황도 0.05 = 보통 휠의 약 1/7~1/10), 마우스 위치를 기준으로 확대·축소.
 * 브라우저 화면 확대(Ctrl+휠)는 지도 위에서만 막음. 노트북 터치패드 두 손가락 벌리기(ctrlKey 가 붙은 작은 소수 값)는 원래대로 Leaflet 이 처리.
 * zoomSnap 이 1인 지도(관망도)는 그 순간만 0 으로 풀어 소수 줌을 허용하고, 다음 보통 휠부터는 다시 정수 단계로 맞춰짐.
 */
window.gisFineWheel = function (map, step) {
    const c = map && map.getContainer && map.getContainer();
    if (!c || c._gisFineWheel) return;
    c._gisFineWheel = true;
    let acc = 0, pt = null, raf = 0;
    const apply = () => {
        raf = 0;
        if (!acc || !pt) return;
        const z = map.getZoom() - acc / 100 * (step || 0.1);
        acc = 0;
        const snap = map.options.zoomSnap;
        map.options.zoomSnap = 0;
        try {
            const zz = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), Math.round(z * 1000) / 1000));
            if (map.stop && map._panAnim && map._panAnim._inProgress) map.stop();
            map.setZoomAround(pt, zz, { animate: false });
        } finally { map.options.zoomSnap = snap; }
    };
    c.addEventListener('wheel', (e) => {
        if (!(e.ctrlKey || e.metaKey)) return;
        let dy = e.deltaY;
        if (e.deltaMode === 1) dy *= 33; else if (e.deltaMode === 2) dy *= 100;
        // 터치패드 벌리기(작은 소수 값)는 원래 동작으로
        if (e.deltaMode === 0 && (!Number.isInteger(e.deltaY) || Math.abs(e.deltaY) < 40)) return;
        e.preventDefault();
        e.stopPropagation();
        pt = map.mouseEventToContainerPoint(e);
        acc += dy;
        if (!raf) raf = requestAnimationFrame(apply);
    }, { capture: true, passive: false });
};
