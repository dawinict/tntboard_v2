BEGIN {
    total_lines = 0
    in_block_comment = 0
    kw_lower_reg = "(^|[^a-zA-Z0-9_])(" tolower(kw_reg) ")([^a-zA-Z0-9_]|$)"

    n_t = split(target_lines_str, t_arr, "|")
    for (i = 1; i <= n_t; i++) {
        if (t_arr[i] != "") target_map[t_arr[i] + 0] = 1
    }
}

function trim(str) {
    gsub(/^[ \t\r\n]+|[ \t\r\n]+$/, "", str)
    return str
}

function count_char(str, ch,    cnt, i, n) {
    cnt = 0
    n = length(str)
    for (i = 1; i <= n; i++) {
        if (substr(str, i, 1) == ch) cnt++
    }
    return cnt
}

# CAST(... AS CHAR(05)) 또는 CONVERT(CHAR(05), ...) 에서 변환 타입/자릿수 추출
function extract_cast_type(snippet,    lsnip, m_str) {
    lsnip = tolower(snippet)
    if (match(lsnip, /as[ \t]+[a-z0-9_]+[ \t]*(\([0-9, \t]+\))?/)) {
        m_str = substr(snippet, RSTART, RLENGTH)
        sub(/^[Aa][Ss][ \t]+/, "", m_str)
        return toupper(trim(m_str))
    }
    if (match(lsnip, /convert[ \t]*\([ \t]*[a-z0-9_]+[ \t]*(\([0-9, \t]+\))?/)) {
        m_str = substr(snippet, RSTART, RLENGTH)
        sub(/^[Cc][Oo][Nn][Vv][Ee][Rr][Tt][ \t]*\([ \t]*/, "", m_str)
        return toupper(trim(m_str))
    }
    return "-"
}

# 괄호 밖(최상위 레벨) 및 문자열 리터럴 밖의 특정 SQL 키워드(FROM, INTO 등) 시작 위치 반환
function find_top_level_kw(sql_str, target_kw_up,    n, c, ch, paren_d, in_sq, word, word_start, uword) {
    n = length(sql_str)
    paren_d = 0
    in_sq = 0
    word = ""
    word_start = 1

    for (c = 1; c <= n; c++) {
        ch = substr(sql_str, c, 1)
        if (ch == "'") {
            in_sq = !in_sq
            word = ""
            continue
        }
        if (in_sq) continue

        if (ch ~ /[A-Za-z0-9_#]/) {
            if (word == "") word_start = c
            word = word ch
        } else {
            if (word != "") {
                uword = toupper(word)
                if (uword == target_kw_up && paren_d == 0) {
                    return word_start
                }
                word = ""
            }
            if (ch == "(") paren_d++
            else if (ch == ")" && paren_d > 0) paren_d--
        }
    }
    if (word != "" && toupper(word) == target_kw_up && paren_d == 0) {
        return word_start
    }
    return 0
}

# 정확한 오프셋(cast_abs_pos) 기반으로 SELECT 절 내 몇 번째 컬럼인지 계산
function parse_select_columns_by_offset(dml_type, target_table, explicit_cols, sel_part, sel_abs_start, cast_abs_pos,    n, sel_abs_end, paren_d, case_d, in_sq, item_cnt, word, c, ch, uword, abs_pos, matched_pos, pos_str, col_n, col_arr, tcol) {
    n = length(sel_part)
    sel_abs_end = sel_abs_start + n - 1

    if (cast_abs_pos < sel_abs_start || cast_abs_pos > sel_abs_end) {
        return "CONDITION_ONLY\t" target_table "\t해당없음(WHERE/JOIN/서브쿼리)\t-"
    }

    paren_d = 0
    case_d = 0
    in_sq = 0
    item_cnt = 1
    matched_pos = 0
    word = ""

    for (c = 1; c <= n; c++) {
        abs_pos = sel_abs_start + c - 1
        if (abs_pos == cast_abs_pos) {
            matched_pos = item_cnt
        }

        ch = substr(sel_part, c, 1)
        if (ch == "'") {
            in_sq = !in_sq
            word = ""
            continue
        }
        if (in_sq) continue

        if (ch ~ /[A-Za-z0-9_]/) {
            word = word ch
        } else {
            if (word != "") {
                uword = toupper(word)
                if (uword == "CASE") case_d++
                else if (uword == "END" && case_d > 0) case_d--
                word = ""
            }
            if (ch == "(") {
                paren_d++
            } else if (ch == ")") {
                if (paren_d > 0) paren_d--
            } else if (ch == "," && paren_d == 0 && case_d == 0) {
                item_cnt++
            }
        }
    }

    if (matched_pos == 0) matched_pos = item_cnt

    pos_str = matched_pos "번째"
    if (explicit_cols != "") {
        col_n = split(explicit_cols, col_arr, ",")
        if (matched_pos <= col_n) {
            tcol = trim(col_arr[matched_pos])
        } else {
            tcol = matched_pos "번째 컬럼(컬럼수불일치)"
        }
    } else {
        tcol = matched_pos "번째 컬럼"
    }
    return dml_type "\t" target_table "\t" tcol "\t" pos_str
}

function analyze_line(target_line,    snippet, cast_type, start, finish, i, block, lblock, line_pos_start, line_pos_end, t_start, t_end, cast_rel_pos, cast_abs_pos, ins_hdr, target_table, search_pos, found_ins, ins_start, ins_len, rel_start, rel_len, abs_start, tmp_arr, rest_offset, rest, lrest, explicit_cols, col_paren, sel_abs_start, after_sel, from_pos, into_pos, after_into, sel_part) {
    if (target_line < 1 || target_line > total_lines) {
        return "ERROR\t해당없음\t확인필요(라인범위초과)\t-\t-"
    }

    snippet = clean_lines[target_line]
    cast_type = extract_cast_type(snippet)

    # 1. 쿼리 블록 경계 탐색
    start = target_line
    while (start > 1) {
        if (is_prop_start[start]) break
        if (is_block_end[start - 1]) break
        start--
    }

    finish = target_line
    while (finish < total_lines) {
        if (is_block_end[finish]) break
        if (is_prop_start[finish + 1]) break
        finish++
    }

    # 라인별 블록 내 문자 오프셋 기록
    block = ""
    for (i = start; i <= finish; i++) {
        line_pos_start[i] = length(block) + 1
        block = block clean_lines[i] "\n"
        line_pos_end[i] = length(block)
    }
    lblock = tolower(block)

    t_start = line_pos_start[target_line]
    t_end = line_pos_end[target_line]
    cast_rel_pos = 1
    if (match(tolower(snippet), kw_lower_reg)) {
        cast_rel_pos = (RSTART > 1) ? RSTART + 1 : RSTART
    }
    cast_abs_pos = t_start + cast_rel_pos - 1

    # 2. target_line 이전에 위치한 가장 가까운 INSERT INTO 탐색
    search_pos = 1
    found_ins = 0
    while (match(substr(lblock, search_pos), /insert[ \t\r\n]+into[ \t\r\n]+[#a-z0-9_.-]+/)) {
        rel_start = RSTART
        rel_len = RLENGTH
        abs_start = search_pos + rel_start - 1
        if (abs_start <= t_end) {
            found_ins = 1
            ins_start = abs_start
            ins_len = rel_len
            search_pos = abs_start + rel_len
        } else {
            break
        }
    }

    if (found_ins) {
        ins_hdr = substr(block, ins_start, ins_len)
        gsub(/^.*[Ii][Nn][Tt][Oo][ \t\r\n]+/, "", ins_hdr)
        ins_hdr = trim(ins_hdr)
        split(ins_hdr, tmp_arr, /[ \t\r\n(]+/)
        target_table = tmp_arr[1]

        rest_offset = ins_start + ins_len
        rest = substr(block, rest_offset)

        explicit_cols = ""
        if (match(rest, /^[ \t\r\n]*\([^)]*\)/)) {
            col_paren = substr(rest, RSTART, RLENGTH)
            gsub(/^[ \t\r\n]*\(|\)[ \t\r\n]*$/, "", col_paren)
            explicit_cols = col_paren
            rest_offset = rest_offset + RSTART + RLENGTH
            rest = substr(block, rest_offset)
        }

        lrest = tolower(rest)
        if (match(lrest, /(^|[ \t\r\n)])select[ \t\r\n]+/)) {
            sel_abs_start = rest_offset + RSTART + RLENGTH - 1
            after_sel = substr(block, sel_abs_start)
            from_pos = find_top_level_kw(after_sel, "FROM")
            sel_part = (from_pos > 1) ? substr(after_sel, 1, from_pos - 1) : after_sel
            return parse_select_columns_by_offset("INSERT_SELECT", target_table, explicit_cols, sel_part, sel_abs_start, cast_abs_pos) "\t" cast_type
        }

        return "INSERT_VALUES\t" target_table "\t확인필요(VALUES/기타구문)\t-\t" cast_type
    }

    # 3. UPDATE 구문 체크
    if (lblock ~ /(^|[ \t\r\n])update[ \t\r\n]+[#a-z0-9_.-]+[ \t\r\n]+set[ \t\r\n]+/) {
        if (match(lblock, /(^|[ \t\r\n])update[ \t\r\n]+[#a-z0-9_.-]+/)) {
            ins_hdr = substr(block, RSTART, RLENGTH)
            gsub(/^.*[Uu][Pp][Dd][Aa][Tt][Ee][ \t\r\n]+/, "", ins_hdr)
            return "UPDATE\t" trim(ins_hdr) "\tUPDATE구문(SET절확인)\t-\t" cast_type
        }
    }

    # 4. SELECT ... INTO #temp 구문 체크 (Sybase 임시테이블 생성 적재)
    if (match(lblock, /(^|[ \t\r\n])select[ \t\r\n]+/)) {
        sel_abs_start = RSTART + RLENGTH
        after_sel = substr(block, sel_abs_start)
        into_pos = find_top_level_kw(after_sel, "INTO")
        from_pos = find_top_level_kw(after_sel, "FROM")
        if (into_pos > 1 && (from_pos == 0 || into_pos < from_pos)) {
            after_into = trim(substr(after_sel, into_pos + 4))
            split(after_into, tmp_arr, /[ \t\r\n,]+/)
            target_table = tmp_arr[1]
            sel_part = substr(after_sel, 1, into_pos - 1)
            return parse_select_columns_by_offset("SELECT_INTO", target_table, "", sel_part, sel_abs_start, cast_abs_pos) "\t" cast_type
        }
    }

    return "SELECT_ONLY\t해당없음\t해당없음(단순조회/조건)\t-\t" cast_type
}

{
    total_lines = FNR
    raw_line = $0
    sub(/\r$/, "", raw_line)
    line = raw_line

    q_cnt = count_char(raw_line, "\"")
    is_prop_start[FNR] = (raw_line ~ /^[ \t]*(\.[a-zA-Z0-9_]+|(const|let|var)[ \t]+[a-zA-Z0-9_]+)[ \t]*=/) ? 1 : 0
    is_block_end[FNR] = 0

    if (raw_line ~ /(;[ \t]*$|`[ \t]*;?[ \t]*$)/) is_block_end[FNR] = 1
    if (is_prop_start[FNR] && q_cnt >= 2 && raw_line ~ /"[ \t]*$/) is_block_end[FNR] = 1
    if (!is_prop_start[FNR] && (q_cnt % 2 == 1) && raw_line ~ /"[ \t]*$/) is_block_end[FNR] = 1

    if (in_block_comment) {
        if (match(line, /\*\//)) {
            line = substr(line, RSTART + RLENGTH)
            in_block_comment = 0
        } else {
            clean_lines[FNR] = ""
            next
        }
    }

    while (match(line, /\/\*/)) {
        prefix = substr(line, 1, RSTART - 1)
        rest = substr(line, RSTART + 2)
        if (match(rest, /\*\//)) {
            line = prefix " " substr(rest, RSTART + RLENGTH)
        } else {
            line = prefix
            in_block_comment = 1
            break
        }
    }

    sub(/--.*/, "", line)
    sub(/\/\/.*/, "", line)
    sub(/^[ \t]*#.*/, "", line)

    sub(/^[ \t]*\.[a-zA-Z0-9_]+[ \t]*=[ \t]*"?/, "", line)
    sub(/^[ \t]*(const|let|var)[ \t]+[a-zA-Z0-9_]+[ \t]*=[ \t]*[`"']?/, "", line)
    if (is_block_end[FNR]) {
        sub(/[`"']?[ \t]*;?[ \t]*$/, "", line)
    }
    line = trim(line)

    clean_lines[FNR] = line
}

END {
    for (i = 1; i <= n_t; i++) {
        lno = t_arr[i] + 0
        if (lno <= 0) continue
        res = analyze_line(lno)
        print lno "\t" res
    }
}
