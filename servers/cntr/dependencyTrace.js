import { Router } from 'express';
import * as XLSX from 'xlsx';
import tdependencyTrace from '../model/tdependencyTrace.js';
import { findSourceSummary } from '../model/tsourceSummary.js';

const router = Router();
const TOP_DOWN_EXPORT_BATCH_SIZE = 500;
const TOP_DOWN_PAGE_SIZE = 50;
const TOP_DOWN_EXPORT_HEADERS = [
    '부서명',
    '업무코드',
    '배치 쉘',    
    '단계',
    '소스분석결과',
    '호출자 파일',
    '참조 타입'
];

function validateTopDownQuery(query, res) {
    const { fileName, refType, srcServer, tgtServer, bizSeCd, deptSeCd } = query;
    if (typeof deptSeCd !== 'string' || !deptSeCd.trim()) {
        res.status(400).json({ message: '부서명을 선택해 주세요.' });
        return null;
    }
    if (typeof bizSeCd !== 'string' || !bizSeCd.trim()) {
        res.status(400).json({ message: '업무구분을 선택해 주세요.' });
        return null;
    }
    if (
        (fileName !== undefined && typeof fileName !== 'string') ||
        (refType !== undefined && typeof refType !== 'string') ||
        (typeof refType === 'string' && refType.length > 50) ||
        bizSeCd.length > 50 ||
        deptSeCd.length > 50 ||
        (srcServer !== undefined && typeof srcServer !== 'string') ||
        (tgtServer !== undefined && typeof tgtServer !== 'string') ||
        (typeof srcServer === 'string' && srcServer.trim().length > 100) ||
        (typeof tgtServer === 'string' && tgtServer.trim().length > 100) ||
        Boolean(srcServer?.trim()) !== Boolean(tgtServer?.trim())
    ) {
        res.status(400).json({ message: 'AS-IS/TO-BE 서버 조합과 파일명 검색어를 확인해 주세요.' });
        return null;
    }
    return {
        fileName: typeof fileName === 'string' ? fileName.trim() : '',
        refType: typeof refType === 'string' ? refType.trim() : '',
        bizSeCd: typeof bizSeCd === 'string' ? bizSeCd.trim() : '',
        deptSeCd: deptSeCd.trim(),
        srcServer: typeof srcServer === 'string' ? srcServer.trim() : '',
        tgtServer: typeof tgtServer === 'string' ? tgtServer.trim() : ''
    };
}

router.get('/servers', async (req, res) => {
    try {
        const rows = await tdependencyTrace.findServerPairs();
        res.json(rows);
    } catch (err) {
        console.error('종속성 조회 서버 목록 조회 오류:', err);
        res.status(500).json({ message: '서버 조합 목록 조회에 실패했습니다.' });
    }
});

router.get('/summary', async (req, res) => {
    try {
        res.json(await findSourceSummary());
    } catch (err) {
        console.error('소스 분석 메뉴 요약 조회 오류:', err);
        res.status(500).json({ message: '소스 분석 메뉴 요약 조회에 실패했습니다.' });
    }
});

router.get('/ref-types', async (req, res) => {
    try {
        const rows = await tdependencyTrace.findReferenceTypes();
        res.json(rows);
    } catch (err) {
        console.error('참조 타입 목록 조회 오류:', err);
        res.status(500).json({ message: '참조 타입 목록 조회에 실패했습니다.' });
    }
});

router.get('/file-content/:logId', async (req, res) => {
    const { logId } = req.params;
    if (!/^[1-9]\d{0,19}$/.test(logId)) {
        return res.status(400).json({ message: '파일 ID가 올바르지 않습니다.' });
    }

    try {
        const row = await tdependencyTrace.findFileContent(logId);
        if (!row) {
            return res.status(404).json({ message: '요청한 파일을 찾을 수 없습니다.' });
        }
        res.json(row);
    } catch (err) {
        console.error('소스 파일 내용 조회 오류:', err);
        res.status(500).json({ message: '소스 파일 내용 조회에 실패했습니다.' });
    }
});

router.get('/top-down', async (req, res) => {
    const filters = validateTopDownQuery(req.query, res);
    if (!filters) return;

    try {
        const rows = await tdependencyTrace.findTopDown(filters);
        res.json(rows);
    } catch (err) {
        console.error('파일 하향식 종속성 조회 오류:', err);
        res.status(500).json({ message: '하향식 종속성 조회에 실패했습니다.' });
    }
});

router.get('/top-down/page', async (req, res) => {
    const filters = validateTopDownQuery(req.query, res);
    if (!filters) return;

    const afterRootId = req.query.afterRootId === undefined ? '0' : req.query.afterRootId;
    if (typeof afterRootId !== 'string' || !/^\d{1,20}$/.test(afterRootId)) {
        res.status(400).json({ message: '페이지 조회 기준 ID가 올바르지 않습니다.' });
        return;
    }

    try {
        const page = await tdependencyTrace.findTopDownPage({
            ...filters,
            afterRootId,
            limit: TOP_DOWN_PAGE_SIZE
        });
        res.json(page);
    } catch (err) {
        console.error('파일 하향식 페이지 조회 오류:', err);
        res.status(500).json({ message: '하향식 종속성 페이지 조회에 실패했습니다.' });
    }
});

router.get('/top-down/export', async (req, res) => {
    const filters = validateTopDownQuery(req.query, res);
    if (!filters) return;

    try {
        const rootCount = await tdependencyTrace.countTopDownRoots(filters);
        const rows = [];
        for (let offset = 0; offset < rootCount; offset += TOP_DOWN_EXPORT_BATCH_SIZE) {
            const batch = await tdependencyTrace.findTopDownExportBatch({
                ...filters,
                limit: TOP_DOWN_EXPORT_BATCH_SIZE,
                offset
            });
            for (const row of batch) {
                rows.push([
                    row.root_dept_nm ?? '-',
                    row.root_biz_se_nm ?? row.root_biz_se_cd,
                    row.root_file_name,
                    row.depth,
                    `${'  '.repeat(Math.max(0, row.depth - 1))}${row.current_target}`,
                    row.parent_file_name,
                    row.current_target_type
                ]);
            }
        }

        const workbook = XLSX.utils.book_new();
        const maxDataRowsPerSheet = 1_048_575;
        const sheetCount = Math.max(1, Math.ceil(rows.length / maxDataRowsPerSheet));
        for (let index = 0; index < sheetCount; index += 1) {
            const start = index * maxDataRowsPerSheet;
            const sheetRows = [
                TOP_DOWN_EXPORT_HEADERS,
                ...rows.slice(start, start + maxDataRowsPerSheet)
            ];
            const worksheet = XLSX.utils.aoa_to_sheet(sheetRows);
            worksheet['!cols'] = [
                { wch: 24 },
                { wch: 20 },
                { wch: 28 },
                { wch: 10 },
                { wch: 48 },
                { wch: 32 },
                { wch: 16 }
            ];
            XLSX.utils.book_append_sheet(
                workbook,
                worksheet,
                sheetCount === 1 ? '하향식 종속성' : `하향식 종속성 ${index + 1}`
            );
        }

        const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', "attachment; filename*=UTF-8''top-down-dependency.xlsx");
        res.send(buffer);
    } catch (err) {
        console.error('파일 하향식 종속성 엑셀 생성 오류:', err);
        res.status(500).json({ message: '하향식 종속성 엑셀 생성에 실패했습니다.' });
    }
});

router.post('/top-down/transfer-status', async (req, res) => {
    const { rootIds, srcServer, tgtServer } = req.body || {};
    if (
        !Array.isArray(rootIds) || rootIds.length === 0 || rootIds.length > 100 ||
        rootIds.some((id) => !Number.isSafeInteger(Number(id)) || Number(id) <= 0) ||
        typeof srcServer !== 'string' || !srcServer.trim() ||
        typeof tgtServer !== 'string' || !tgtServer.trim()
    ) {
        return res.status(400).json({ message: '선택한 시작 쉘과 서버 조합을 확인해 주세요.' });
    }

    try {
        const rows = await tdependencyTrace.findTopDownTransferStatus({
            rootIds: [...new Set(rootIds.map(Number))],
            srcServer: srcServer.trim(),
            tgtServer: tgtServer.trim()
        });
        res.json(rows);
    } catch (err) {
        console.error('하향식 이관 상태 조회 오류:', err);
        res.status(500).json({ message: '하향식 이관 상태 조회에 실패했습니다.' });
    }
});

router.get('/bottom-up', async (req, res) => {
    const { targetName, srcServer, tgtServer, bizSeCd, deptSeCd } = req.query;
    if (typeof deptSeCd !== 'string' || !deptSeCd.trim()) {
        return res.status(400).json({ message: '부서명을 선택해 주세요.' });
    }
    if (
        typeof targetName !== 'string' || !targetName.trim() ||
        (bizSeCd !== undefined && typeof bizSeCd !== 'string') ||
        (typeof bizSeCd === 'string' && bizSeCd.length > 50) ||
        deptSeCd.length > 50 ||
        typeof srcServer !== 'string' || !srcServer.trim() ||
        typeof tgtServer !== 'string' || !tgtServer.trim()
    ) {
        return res.status(400).json({ message: '테이블명 또는 SQL 파일명과 AS-IS/TO-BE 서버 조합을 입력해 주세요.' });
    }

    try {
        const rows = await tdependencyTrace.findBottomUp({
            targetName: targetName.trim(),
            bizSeCd: typeof bizSeCd === 'string' ? bizSeCd.trim() : '',
            deptSeCd: typeof deptSeCd === 'string' ? deptSeCd.trim() : '',
            srcServer: srcServer.trim(),
            tgtServer: tgtServer.trim()
        });
        res.json(rows);
    } catch (err) {
        console.error('파일 상향식 종속성 조회 오류:', err);
        res.status(500).json({ message: '상향식 종속성 조회에 실패했습니다.' });
    }
});

router.get('/file-search', async (req, res) => {
    const { fileName, bizSeCd, deptSeCd } = req.query;
    if (
        (fileName !== undefined && typeof fileName !== 'string') ||
        (bizSeCd !== undefined && typeof bizSeCd !== 'string') ||
        (deptSeCd !== undefined && typeof deptSeCd !== 'string') ||
        (typeof fileName === 'string' && fileName.trim().length > 255) ||
        (typeof bizSeCd === 'string' && bizSeCd.trim().length > 50) ||
        (typeof deptSeCd === 'string' && deptSeCd.trim().length > 50)
    ) {
        return res.status(400).json({ message: '파일명, 부서명 또는 업무코드 검색 조건을 확인해 주세요.' });
    }

    const filters = {
        fileName: typeof fileName === 'string' ? fileName.trim() : '',
        bizSeCd: typeof bizSeCd === 'string' ? bizSeCd.trim() : '',
        deptSeCd: typeof deptSeCd === 'string' ? deptSeCd.trim() : ''
    };
    if (!filters.fileName && !filters.bizSeCd && !filters.deptSeCd) {
        return res.status(400).json({ message: '파일명, 부서명 또는 업무코드 중 하나를 입력하거나 선택해 주세요.' });
    }

    try {
        const rows = await tdependencyTrace.findFilesByName(filters);
        res.json(rows);
    } catch (err) {
        console.error('파일명 검색 오류:', err);
        res.status(500).json({ message: '파일명 검색에 실패했습니다.' });
    }
});

router.get('/content-search', async (req, res) => {
    const { fileName, keyword, srcServer, tgtServer, bizSeCd, deptSeCd } = req.query;
    if (typeof deptSeCd !== 'string' || !deptSeCd.trim()) {
        return res.status(400).json({ message: '부서명을 선택해 주세요.' });
    }
    if (
        (fileName !== undefined && typeof fileName !== 'string') ||
        (bizSeCd !== undefined && typeof bizSeCd !== 'string') ||
        (typeof bizSeCd === 'string' && bizSeCd.length > 50) ||
        deptSeCd.length > 50 ||
        typeof keyword !== 'string' || !keyword.trim() ||
        typeof srcServer !== 'string' || !srcServer.trim() ||
        typeof tgtServer !== 'string' || !tgtServer.trim()
    ) {
        return res.status(400).json({ message: '검색 키워드와 AS-IS/TO-BE 서버 조합을 입력해 주세요.' });
    }

    try {
        const rows = await tdependencyTrace.findContentMatches({
            fileName: typeof fileName === 'string' ? fileName.trim() : '',
            bizSeCd: typeof bizSeCd === 'string' ? bizSeCd.trim() : '',
            deptSeCd: typeof deptSeCd === 'string' ? deptSeCd.trim() : '',
            keyword: keyword.trim(),
            srcServer: srcServer.trim(),
            tgtServer: tgtServer.trim()
        });
        res.json(rows);
    } catch (err) {
        console.error('파일 내용 키워드 조회 오류:', err);
        res.status(500).json({ message: '파일 내용 키워드 조회에 실패했습니다.' });
    }
});

export default router;
