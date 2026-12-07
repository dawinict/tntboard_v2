# Svelte + TS + Vite

This template should help get you started developing with Svelte and TypeScript in Vite.

## Recommended IDE Setup

[VS Code](https://code.visualstudio.com/) + [Svelte](https://marketplace.visualstudio.com/items?itemName=svelte.svelte-vscode).

## Need an official Svelte framework?

Check out [SvelteKit](https://github.com/sveltejs/kit#readme), which is also powered by Vite. Deploy anywhere with its serverless-first approach and adapt to various platforms, with out of the box support for TypeScript, SCSS, and Less, and easily-added support for mdsvex, GraphQL, PostCSS, Tailwind CSS, and more.

## Technical considerations

**Why use this over SvelteKit?**

- It brings its own routing solution which might not be preferable for some users.
- It is first and foremost a framework that just happens to use Vite under the hood, not a Vite app.

This template contains as little as possible to get started with Vite + TypeScript + Svelte, while taking into account the developer experience with regards to HMR and intellisense. It demonstrates capabilities on par with the other `create-vite` templates and is a good starting point for beginners dipping their toes into a Vite + Svelte project.

Should you later need the extended capabilities and extensibility provided by SvelteKit, the template has been structured similarly to SvelteKit so that it is easy to migrate.

**Why `global.d.ts` instead of `compilerOptions.types` inside `jsconfig.json` or `tsconfig.json`?**

Setting `compilerOptions.types` shuts out all other types not explicitly listed in the configuration. Using triple-slash references keeps the default TypeScript setting of accepting type information from the entire workspace, while also adding `svelte` and `vite/client` type information.

**Why include `.vscode/extensions.json`?**

Other templates indirectly recommend extensions via the README, but this file allows VS Code to prompt the user to install the recommended extension upon opening the project.

**Why enable `allowJs` in the TS template?**

While `allowJs: false` would indeed prevent the use of `.js` files in the project, it does not prevent the use of JavaScript syntax in `.svelte` files. In addition, it would force `checkJs: false`, bringing the worst of both worlds: not being able to guarantee the entire codebase is TypeScript, and also having worse typechecking for the existing JavaScript. In addition, there are valid use cases in which a mixed codebase may be relevant.

**Why is HMR not preserving my local component state?**

HMR state preservation comes with a number of gotchas! It has been disabled by default in both `svelte-hmr` and `@sveltejs/vite-plugin-svelte` due to its often surprising behavior. You can read the details [here](https://github.com/rixo/svelte-hmr#svelte-hmr).

If you have state that's important to retain within a component, consider creating an external store which would not be replaced by HMR.

```ts
// store.ts
// An extremely simple external store
import { writable } from 'svelte/store'
export default writable(0)
```
# dawinM1_IBK

## SQL 디버그 로그 사용 방법

공통 DB 연결부를 통해 실행하는 `query`, `batch`, 그리고 `getConnection()`으로 얻은 연결의 쿼리를 기록합니다. 별도 패키지나 인터넷 연결은 필요하지 않습니다.

### 로그 동작

- `DEBUG_SQL`을 켜지 않아도 **실패한 쿼리**는 `[sql-debug]` 로그로 남습니다. 요청 경로, SQL, 실행 시간, DB 오류가 기록되고 바인딩 값은 생략됩니다.
- `DEBUG_SQL=1`이면 **성공한 쿼리도** 기록됩니다. 조회는 반환 행 수, 쓰기 쿼리는 변경 행 수가 표시됩니다. 성공·실패 쿼리 모두 바인딩 값이 반영된 SQL을 출력합니다.
- 로그의 JSON 헤더 다음 줄부터 실행 가능한 SQL이 표시됩니다. 헤더 주석과 SQL을 함께 복사해 SQL 클라이언트에서 실행할 수 있습니다. SQL 바깥의 공백은 정리하고, 줄 주석은 블록 주석으로 바꾸지만 문자열 값은 보존합니다. 바인딩 개수가 맞지 않거나 드라이버 이스케이프를 사용할 수 없으면 헤더에 렌더링 오류와 파라미터가 표시되고, SQL은 템플릿 그대로 남습니다.
- 바인딩 값을 SQL에 직접 반영하므로 긴 값이나 대량 `batch` 쿼리는 로그를 크게 만들 수 있습니다. `DEBUG_SQL=1`은 필요한 시간에만 켜고, 로그 파일에는 회전·보관 정책을 적용하세요.
- 출력된 SQL은 실제 변경 쿼리일 수 있으므로 복사해 실행하기 전에 대상 DB와 작업 내용을 확인하세요.
- 로그에는 요청 경로가 포함되지만 URL의 쿼리 문자열은 포함되지 않습니다.
- 로그는 별도 파일이 아니라 서버의 표준 출력/오류에 기록됩니다. systemd로 실행 중이면 보통 `journalctl`로 확인합니다.

### Linux에서 직접 실행할 때

프로젝트 루트에서 백엔드를 실행합니다.

```sh
cd /프로젝트/경로/dawinM1_IBK_V2
DEBUG_SQL=1 node servers/server.js
```

`DEBUG_SQL=1`은 이 명령으로 시작한 Node 프로세스에만 적용됩니다. 이미 systemd로 서버를 실행하고 있다면 같은 포트를 사용하는 서버를 별도로 실행하지 말고, 아래 systemd 설정을 이용하세요.

### systemd 서비스에서 켜기

`<서비스명>`을 실제 서비스 이름으로 바꾸어 실행합니다.

1. 서비스 설정 편집:

   ```sh
   sudo systemctl edit <서비스명>
   ```

2. 편집기에 다음 설정을 추가하고 저장합니다.

   ```ini
   [Service]
   Environment=DEBUG_SQL=1
   ```

3. 설정을 다시 읽히고 백엔드 서비스를 재시작합니다.

   ```sh
   sudo systemctl daemon-reload
   sudo systemctl restart <서비스명>
   sudo systemctl status <서비스명>
   ```

### 로그 확인

실시간 로그와 여러 줄 SQL 전체를 보려면:

```sh
sudo journalctl -u <서비스명> -f -o cat
```

최근 30분 기록을 확인하려면:

```sh
sudo journalctl -u <서비스명> --since "30 minutes ago" -o cat
```

SQL은 여러 줄로 출력되므로 `grep '[sql-debug]'`로 헤더만 필터링하면 SQL 본문이 빠집니다. 각 블록의 JSON 헤더에서 `request` 경로와 `durationMs`, `rowCount` 또는 `affectedRows`를 확인하고, 그 아래 SQL 블록을 복사해 실행할 수 있습니다. 실패한 경우 헤더의 `error`에서 메시지와 DB 오류 코드를 확인합니다.

### 소스에서 변경할 위치

- 디버그 모드 판정: `servers/db/sqlLogging.js`의 `SQL_DEBUG_ENABLED`입니다. 소스 값을 바꾸는 대신 서버 실행 환경에 `DEBUG_SQL=1`을 지정하고, 변경 후 백엔드를 재시작합니다.
- SQL 렌더링 실패 시 파라미터 표시 제한: 같은 파일의 `formatParams()` 안에 있는 `maxArrayLength: 100`과 `maxStringLength: 2000`입니다. 정상적으로 렌더링되는 SQL에는 바인딩 값이 직접 포함됩니다.
- 공통 DB 연결에 로거 적용: `servers/db/dbconn.js` 아래쪽의 `createSqlLoggingProxy(pool)`입니다. 새 DB 풀이나 별도 연결을 추가하면 해당 연결도 이 래퍼를 거치게 해야 합니다.
- 요청 경로 연결: `servers/server.js`의 `sqlRequestContext.run(...)` 미들웨어입니다. SQL 로그의 `request` 항목을 만드는 곳입니다.

### 끄기

systemd 설정에서 `Environment=DEBUG_SQL=1` 줄을 제거한 뒤 다시 적용하고 재시작합니다.

```sh
sudo systemctl daemon-reload
sudo systemctl restart <서비스명>
```

직접 실행한 경우에는 `DEBUG_SQL=1` 없이 서버를 다시 시작하면 됩니다. 바인딩 값에 로그인 비밀번호, 토큰 또는 업무 데이터가 포함될 수 있습니다. 디버그 로그 파일의 접근 권한을 제한하고, 필요한 시간에만 디버그 모드를 켠 뒤 진단이 끝나면 로그를 안전하게 보관하거나 삭제하세요.

안녕하세요