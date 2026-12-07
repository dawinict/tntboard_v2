import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import mariadb from 'mariadb';
import { formatRunnableSql, renderBoundSql } from './sqlLogging.js';

const pool = mariadb.createPool({ host: 'localhost' });
const escapeValue = pool.escape.bind(pool);

after(() => pool.end());

test('renders bound values while preserving question marks in SQL text', () => {
    const sql = "SELECT '?' AS literal, ? AS name /* ? */ -- ?\n, ? AS value";
    const rendered = renderBoundSql(sql, [1, "O'Reilly"], escapeValue);

    assert.equal(rendered.sql, `SELECT '?' AS literal, 1 AS name /* ? */ -- ?\n, ${escapeValue("O'Reilly")} AS value`);
});

test('uses the MariaDB escape rules for array values', () => {
    const rendered = renderBoundSql('SELECT * FROM item WHERE id IN (?)', [[1, 2, null]], escapeValue);

    assert.equal(rendered.sql, 'SELECT * FROM item WHERE id IN (1,2,NULL)');
});

test('reports mismatched placeholder counts instead of emitting incomplete SQL', () => {
    const rendered = renderBoundSql('SELECT ? + ?', [1], escapeValue);

    assert.match(rendered.error, /2 placeholders but received 1 values/);
    assert.equal(rendered.sql, undefined);
});

test('formats SQL whitespace without changing quoted values', () => {
    const formatted = formatRunnableSql("SELECT    'a  b' AS text,\n\tcol -- description\nFROM table_name");

    assert.equal(formatted, "SELECT 'a  b' AS text,\ncol /* description */ FROM table_name");
});
