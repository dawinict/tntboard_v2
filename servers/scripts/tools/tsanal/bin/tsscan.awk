BEGIN {
    target_kw_lower = "(^|[^a-zA-Z0-9_])(" tolower(target_kw) ")([^a-zA-Z0-9_]|$)"
    in_block_comment = 0
}

{
    raw_line = $0
    sub(/\r$/, "", raw_line)
    line = raw_line

    if (in_block_comment) {
        if (match(line, /\*\//)) {
            line = substr(line, RSTART + RLENGTH)
            in_block_comment = 0
        } else {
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
    sub(/"[ \t]*$/, "", line)
    gsub(/^[ \t]+|[ \t]+$/, "", line)

    if (line == "") next

    if (match(tolower(line), target_kw_lower)) {
        gsub(/"/, "\"\"", line)
        gsub(/[\r\n]+/, " ", line)
        print FNR delim "\"" line "\""
    }
}
