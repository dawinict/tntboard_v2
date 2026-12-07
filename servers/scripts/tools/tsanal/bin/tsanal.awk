BEGIN {
    IGNORECASE = 1; 
    pgm_name = "-"; pgm_desc = "-"; domain = "-"; cycle = "-";
    tbl_cnt = 0; ext_cnt = 0;
    in_block_comment = 0;
}

function trim(str) {
    gsub(/^[ \t]+|[ \t\r]+$/, "", str);
    return str;
}

function clean_meta(val) {
    val = trim(val);
    sub(/[ \t]*\*\/.*/, "", val);
    # [수정] 들어오는 값의 모든 쌍따옴표를 완전히 삭제 (CSV 충돌 방지)
    gsub(/"/, "", val);
    return trim(val);
}

function extract_meta(line_str, regex) {
    if (match(line_str, regex)) {
        return clean_meta(substr(line_str, RSTART + RLENGTH));
    }
    return "";
}

function add_table(t) {
    t = trim(t);
    gsub(/[^a-zA-Z0-9_]/, "", t);
    if (t == "") return;
    if (tbl_ex != "" && t ~ "^(" tbl_ex ")") return;
    t_upper = toupper(t);
    if (!(t_upper in tbl_map)) {
        tbl_map[t_upper] = 1;
        tbl_list[tbl_cnt++] = t_upper;
    }
}

function scan_tables_in_line(line) {
    n = split(line, words, /[^a-zA-Z0-9_]+/);
    for (i=1; i<=n; i++) {
        # [수정] 단어 처음부터 끝까지 정확히 일치할 때만($) 테이블로 인정
        if (tbl_prefix != "" && words[i] ~ "^(" tbl_prefix ")$") {
            add_table(words[i]);
        }
    }
}

{
    line = $0;

    if (pgm_name == "-") { val = extract_meta(line, reg_name); if (val != "") pgm_name = val; }
    if (pgm_desc == "-") { val = extract_meta(line, reg_desc); if (val != "") pgm_desc = val; }
    if (domain == "-") { val = extract_meta(line, reg_dom); if (val != "") domain = val; }
    if (cycle == "-") { val = extract_meta(line, reg_cyc); if (val != "") cycle = val; }

    clean_line = line;
    if (in_block_comment) {
        if (match(clean_line, /\*\//)) { clean_line = substr(clean_line, RSTART + RLENGTH); in_block_comment = 0; }
        else { clean_line = ""; }
    }
    while (match(clean_line, /\/\*/)) {
        prefix = substr(clean_line, 1, RSTART - 1);
        rest = substr(clean_line, RSTART + 2);
        if (match(rest, /\*\//)) { clean_line = prefix " " substr(rest, RSTART + RLENGTH); }
        else { clean_line = prefix; in_block_comment = 1; break; }
    }
    if (!in_block_comment) {
        sub(/--.*/, "", clean_line);
        sub(/\/\/.*/, "", clean_line);
        sub(/^[ \t]*#.*/, "", clean_line);
    }
    clean_line = trim(clean_line);

    if (clean_line != "") {
        scan_tables_in_line(clean_line);
        if (clean_line ~ /\.sql/) {
            temp_str = clean_line;
            while (match(temp_str, /[a-zA-Z0-9_./-]+\.sql/)) {
                ext_sql_list[ext_cnt++] = substr(temp_str, RSTART, RLENGTH);
                temp_str = substr(temp_str, RSTART + RLENGTH);
            }
        }
    }
}

END {
    if (tbl_cnt == 0 && deep_scan == "Y") {
        for (e=0; e<ext_cnt; e++) {
            sql_file = ext_sql_list[e];
            if (sql_file !~ /^\//) {
                target_cand = fdir "/" sql_file;
                if ((getline _tmp < target_cand) <= 0) {
                    n = split(sql_file, sp, "/");
                    target_cand = fdir "/../sql/" sp[n];
                }
                close(target_cand);
                sql_file = target_cand;
            }
            while ((getline sql_line < sql_file) > 0) { scan_tables_in_line(sql_line); }
            close(sql_file);
        }
    }

    tables_str = "";
    for (t=0; t<tbl_cnt; t++) {
        tables_str = (tables_str == "") ? tbl_list[t] : tables_str " " tbl_list[t];
    }
    if (tables_str == "") tables_str = "-";

    n = split(file, path_parts, "/");
    filename = path_parts[n];
    print filename delim "\"" pgm_name "\"" delim "\"" pgm_desc "\"" delim "\"" domain "\"" delim "\"" cycle "\"" delim tables_str;
}
