import { AsyncLocalStorage } from 'node:async_hooks';
import { inspect } from 'node:util';

export const sqlRequestContext = new AsyncLocalStorage();
// 서버 시작 시 DEBUG_SQL=1이면 성공 쿼리와 바인딩 값을 기록합니다. 값을 바꾼 뒤에는 서버를 재시작해야 합니다.
// 바인딩 값에 비밀번호 등 민감한 값이 들어갈 수 있으므로 필요한 시간에만 켜세요.
const SQL_DEBUG_ENABLED = process.env.DEBUG_SQL === '1';

function getQueryDetails(args) {
    // 드라이버의 문자열/옵션 객체 입력을 로그용 SQL과 파라미터로 정리하며 실제 실행 인자는 바꾸지 않습니다.
    const [query, values] = args;
    if (typeof query === 'string') {
        return { sql: query, params: values ?? [] };
    }

    if (query && typeof query === 'object') {
        const sql = query.sql ?? query.query ?? inspect(query, { depth: 2 });
        const params = query.values ?? query.params ?? values ?? [];
        return { sql: String(sql), params };
    }

    return { sql: String(query), params: values ?? [] };
}

function getPlaceholderPositions(sql) {
    const positions = [];
    let quote = null;
    let inLineComment = false;
    let inBlockComment = false;

    for (let index = 0; index < sql.length; index += 1) {
        const character = sql[index];
        const nextCharacter = sql[index + 1];

        if (inLineComment) {
            if (character === '\n') inLineComment = false;
            continue;
        }

        if (inBlockComment) {
            if (character === '*' && nextCharacter === '/') {
                inBlockComment = false;
                index += 1;
            }
            continue;
        }

        if (quote) {
            if (character === '\\' && quote !== '`') {
                index += 1;
            } else if (character === quote) {
                if (nextCharacter === quote) index += 1;
                else quote = null;
            }
            continue;
        }

        if (character === '/' && nextCharacter === '*') {
            inBlockComment = true;
            index += 1;
        } else if (character === '#' || (
            character === '-' &&
            nextCharacter === '-' &&
            (index + 2 >= sql.length || sql.charCodeAt(index + 2) <= 32)
        )) {
            inLineComment = true;
            if (character === '-') index += 1;
        } else if (character === "'" || character === '"' || character === '`') {
            quote = character;
        } else if (character === '?') {
            positions.push(index);
        }
    }

    return positions;
}

export function renderBoundSql(sql, params, escapeValue) {
    const values = params == null ? [] : Array.isArray(params) ? params : [params];
    const positions = getPlaceholderPositions(sql);

    if (positions.length !== values.length) {
        return {
            error: `Found ${positions.length} placeholders but received ${values.length} values`
        };
    }
    if (positions.length > 0 && typeof escapeValue !== 'function') {
        return { error: 'MariaDB value escaping is unavailable' };
    }

    let renderedSql = '';
    let previousPosition = 0;
    try {
        positions.forEach((position, index) => {
            renderedSql += sql.slice(previousPosition, position);
            renderedSql += escapeValue(values[index]);
            previousPosition = position + 1;
        });
    } catch (error) {
        return { error: `Could not escape bind values: ${error?.message ?? String(error)}` };
    }

    renderedSql += sql.slice(previousPosition);
    return { sql: renderedSql };
}

export function formatRunnableSql(sql, lineWidth = 88) {
    let normalized = '';
    let quote = null;
    let pendingSpace = false;

    const appendSpace = () => {
        if (pendingSpace && normalized.length > 0) normalized += ' ';
        pendingSpace = false;
    };

    for (let index = 0; index < sql.length; index += 1) {
        const character = sql[index];
        const nextCharacter = sql[index + 1];

        if (quote) {
            normalized += character;
            if (character === '\\' && quote !== '`') {
                if (nextCharacter !== undefined) normalized += sql[++index];
            } else if (character === quote) {
                if (nextCharacter === quote) normalized += sql[++index];
                else quote = null;
            }
            continue;
        }

        if (/\s/.test(character)) {
            pendingSpace = true;
            continue;
        }

        if (character === '/' && nextCharacter === '*') {
            const commentEnd = sql.indexOf('*/', index + 2);
            const end = commentEnd === -1 ? sql.length : commentEnd + 2;
            appendSpace();
            normalized += sql.slice(index, end);
            pendingSpace = true;
            index = end - 1;
            continue;
        }

        const isDashComment =
            character === '-' &&
            nextCharacter === '-' &&
            (index + 2 >= sql.length || sql.charCodeAt(index + 2) <= 32);
        if (character === '#' || isDashComment) {
            const commentEnd = sql.indexOf('\n', index);
            const end = commentEnd === -1 ? sql.length : commentEnd;
            const commentStart = index + (isDashComment ? 2 : 1);
            const comment = sql.slice(commentStart, end).trim().replace(/\*\//g, '* /');
            appendSpace();
            if (comment) normalized += `/* ${comment} */`;
            pendingSpace = true;
            index = end - 1;
            continue;
        }

        appendSpace();
        normalized += character;
        if (character === "'" || character === '"' || character === '`') quote = character;
    }

    normalized = normalized.trim();
    let formatted = '';
    let currentLineLength = 0;
    quote = null;
    let inBlockComment = false;

    for (let index = 0; index < normalized.length; index += 1) {
        const character = normalized[index];
        const nextCharacter = normalized[index + 1];

        if (inBlockComment) {
            formatted += character;
            currentLineLength += 1;
            if (character === '*' && nextCharacter === '/') {
                formatted += '/';
                currentLineLength += 1;
                inBlockComment = false;
                index += 1;
            }
            continue;
        }

        if (quote) {
            formatted += character;
            currentLineLength += 1;
            if (character === '\\' && quote !== '`') {
                if (nextCharacter !== undefined) {
                    formatted += normalized[++index];
                    currentLineLength += 1;
                }
            } else if (character === quote) {
                if (nextCharacter === quote) {
                    formatted += normalized[++index];
                    currentLineLength += 1;
                } else quote = null;
            }
            continue;
        }

        if (character === '/' && nextCharacter === '*') {
            inBlockComment = true;
            formatted += '/*';
            currentLineLength += 2;
            index += 1;
        } else if (character === "'" || character === '"' || character === '`') {
            quote = character;
            formatted += character;
            currentLineLength += 1;
        } else if (character === ',') {
            formatted += ',\n';
            currentLineLength = 0;
        } else if (character === ' ') {
            if (currentLineLength === 0) {
                continue;
            }
            if (currentLineLength >= lineWidth) {
                formatted += '\n';
                currentLineLength = 0;
            } else {
                formatted += character;
                currentLineLength += 1;
            }
        } else {
            formatted += character;
            currentLineLength += 1;
        }
    }

    return formatted;
}

function renderSql(method, sql, params, escapeValue) {
    if (method === 'batch' && Array.isArray(params) && params.length > 0 && params.every(Array.isArray)) {
        const statements = params.map((row) => renderBoundSql(sql, row, escapeValue));
        const failedStatement = statements.find((statement) => statement.error);
        if (failedStatement) return failedStatement;
        return {
            sql: statements.map(({ sql: statement }) => {
                const trimmedStatement = statement.trimEnd();
                return trimmedStatement.endsWith(';') ? trimmedStatement : `${trimmedStatement}\n;`;
            }).join('\n')
        };
    }

    return renderBoundSql(sql, params, escapeValue);
}

function formatParams(params, includeValues) {
    if (!includeValues) return '[omitted; set DEBUG_SQL=1 to include bind values]';
    return inspect(params, {
        // 중첩된 파라미터 객체를 표시할 최대 깊이입니다.
        depth: 5,
        // 배열에서 출력할 최대 항목 수입니다. 전체 항목을 보려면 null로 변경하세요.
        maxArrayLength: 100,
        // 각 문자열에서 출력할 최대 문자 수입니다. 전체 문자열을 보려면 null로 변경하세요.
        maxStringLength: 2000,
        breakLength: 120
    });
}

function getResultSummary(result) {
    // SELECT 결과는 행 수로, INSERT/UPDATE 등은 드라이버가 반환한 변경 행 수로 요약합니다.
    if (Array.isArray(result)) return { rowCount: result.length };
    if (typeof result?.affectedRows === 'number') {
        return { affectedRows: result.affectedRows };
    }
    return { rowCount: null };
}

function logQuery({ method, args, durationMs, result, error, escapeValue }) {
    const { sql, params } = getQueryDetails(args);
    const rendered = SQL_DEBUG_ENABLED ? renderSql(method, sql, params, escapeValue) : { sql };
    // AsyncLocalStorage에 요청 정보가 없으면 서버 요청 외부에서 실행된 쿼리로 표시합니다.
    const request = sqlRequestContext.getStore() ?? { method: 'BACKGROUND', path: 'unattributed' };
    const entry = {
        request: `${request.method} ${request.path}`,
        dbMethod: method,
        durationMs,
        ...(rendered.error
            ? {
                sqlRenderError: rendered.error,
                params: formatParams(params, SQL_DEBUG_ENABLED)
            }
            : SQL_DEBUG_ENABLED
                ? {}
                : { params: formatParams(params, false) }),
        ...(error
            ? {
                error: {
                    message: error?.message ?? String(error),
                    code: error?.code,
                    errno: error?.errno,
                    sqlState: error?.sqlState
                }
            }
            : getResultSummary(result))
    };
    const statement = formatRunnableSql(rendered.sql ?? sql);
    const trimmedStatement = statement.trimEnd();
    const executableSql = trimmedStatement.endsWith(';') ? trimmedStatement : `${trimmedStatement}\n;`;
    const output = `-- [sql-debug] ${JSON.stringify(entry)}\n${executableSql}`;
    if (error) console.error(output);
    else console.info(output);
}

async function executeLogged(method, args, execute, escapeValue) {
    const startedAt = Date.now();
    try {
        const result = await execute(...args);
        // 성공 쿼리는 DEBUG_SQL=1일 때만 남기고, 실행 결과는 호출한 코드에 그대로 반환합니다.
        if (SQL_DEBUG_ENABLED) {
            logQuery({ method, args, durationMs: Date.now() - startedAt, result, escapeValue });
        }
        return result;
    } catch (error) {
        // 실패 쿼리는 항상 기록한 뒤 원래 오류를 다시 던져 상위 코드가 기존처럼 처리하게 합니다.
        logQuery({ method, args, durationMs: Date.now() - startedAt, error, escapeValue });
        throw error;
    }
}

export function createSqlLoggingProxy(target) {
    // query/batch와 getConnection()으로 얻은 연결을 감쌉니다. batch는 DB 일괄 저장 호출이며 업무 배치 실행이 아닙니다.
    return new Proxy(target, {
        get(dbTarget, property) {
            const value = Reflect.get(dbTarget, property, dbTarget);
            if (property === 'query' || property === 'batch') {
                const escapeValue = typeof dbTarget.escape === 'function' ? dbTarget.escape.bind(dbTarget) : undefined;
                return (...args) => executeLogged(property, args, value.bind(dbTarget), escapeValue);
            }
            if (property === 'getConnection' && typeof value === 'function') {
                return async (...args) => createSqlLoggingProxy(await value.apply(dbTarget, args));
            }
            return typeof value === 'function' ? value.bind(dbTarget) : value;
        }
    });
}
