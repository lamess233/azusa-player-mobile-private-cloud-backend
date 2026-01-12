// @ts-nocheck
const INDEX_HTML = `
<!DOCTYPE html>
<html>
    <head>
        <meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
        <title>Multi-User Private Cloud</title>
    </head>
    <body>
        <h2>Azusa Player Mobile - Multi-User Private Cloud</h2>
        <h3>管理员设置</h3>
        <p>请在 Deno Deploy 的 "Environment Variables" 设置中，添加以下环境变量:</p>
        <ul>
            <li><b>APM_CLOUD_ALLOWED_USERS</b>: 一个用逗号分隔的用户名列表，这些用户被授权使用本服务。</li>
            <li>例如: <code>userA,userB,my-other-device</code></li>
        </ul>
        <h3>普通用户设置</h3>
        <p>请在APP的私有云设置中，将服务器地址设置为以下格式 (末尾必须有斜杠):</p>
        <p><pre><code>https://<你的域名>/<你的用户名>/</code></pre></p>
        <p>其中 <b><你的用户名></b> 必须是管理员在环境变量中设置的用户名之一。</p>
    </body>
</html>
`;
const BLOCK_SIZE = 64000; // Deno KV limit is 64k
const DB_KEY_PREFIX = "user_backup";

const response200 = (data: string | ArrayBuffer | Uint8Array = "Ok") => {
  return new Response(
    data,
    {
      status: 200,
    },
  );
};
const response200HTML = (data: string) => {
  return new Response(
    data,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
      },
      status: 200,
    },
  );
};
const response404 = () => {
  return new Response(
    "Not Found or User Not Allowed",
    {
      status: 404,
    },
  );
};

const handler: Deno.ServeHandler = async (req, _) => {
  // 1. Load user whitelist from environment variables
  const allowedUsersSrc = Deno.env.get("APM_CLOUD_ALLOWED_USERS") ?? "";
  const allowedUsers = new Set(allowedUsersSrc.split(',').filter(u => u));

  const url = new URL(req.url);

  // 2. Extract UserID from the first level of the path
  const pathSegments = url.pathname.split('/').filter(p => p);
  if (pathSegments.length === 0) {
    if (url.pathname === "/") {
      return response200HTML(INDEX_HTML);
    }
    return response404();
  }
  const userID = pathSegments[0];
  const reqPath = `/${pathSegments.slice(1).join('/')}`;

  // 3. Validate if the UserID is in the whitelist
  if (!allowedUsers.has(userID)) {
    return response404();
  }

  // 4. Route to upload/download logic
  if (reqPath.toLowerCase() === "/upload") {
    // Gzip decompression & get data
    let data: ArrayBuffer;
    if (req.headers.get("content-encoding") === "gzip") {
      if (!req.body) {
        data = new ArrayBuffer(0);
      } else {
        const decompressionStream = new DecompressionStream("gzip");
        const decompressedStream = req.body.pipeThrough(decompressionStream);
        data = await new Response(decompressedStream).arrayBuffer();
      }
    } else {
      data = await req.arrayBuffer();
    }
    console.log(`[${userID}] upload size: `, data.byteLength);

    // Save data to deno kv
    const db = await Deno.openKv();
    const userDbKeyPrefix = [DB_KEY_PREFIX, userID];
    // delete old one
    const currentData = [];
    const iter = db.list({ prefix: userDbKeyPrefix });
    for await (const res of iter) {
      currentData.push(res);
    }
    await Promise.all(currentData.map((res) => db.delete(res.key)));
    // save new one, split by block size
    const saveOps = [];
    let pos = 0;
    let index = 0;
    while (pos < data.byteLength) {
      const endPos = Math.min(data.byteLength, pos + BLOCK_SIZE);
      const partData = data.slice(pos, endPos);
      saveOps.push(db.set([...userDbKeyPrefix, index], partData));
      pos = endPos;
      index += 1;
    }
    saveOps.push(db.set([...userDbKeyPrefix, "size"], index));
    await Promise.all(saveOps);
    return response200();

  } else if (reqPath.toLowerCase().startsWith("/download")) {
    // read data from deno kv
    const db = await Deno.openKv();
    const userDbKeyPrefix = [DB_KEY_PREFIX, userID];
    // read kv size
    const sizeResult = await db.get<number>([...userDbKeyPrefix, "size"]);
    if (sizeResult.versionstamp === null) {
      return response404(); // not found
    }
    // read data block by block
    const dataQueryOps = [];
    for (let i = 0; i < sizeResult.value; i++) {
      dataQueryOps.push(db.get<ArrayBuffer>([...userDbKeyPrefix, i]));
    }
    let blockResultList = await Promise.all(dataQueryOps);
    blockResultList = blockResultList.filter((res) =>
      res.versionstamp !== null
    );
    // make one big data
    const byteLength = blockResultList.map((res) =>
      res.value?.byteLength ?? 0
    ).reduce((pv, cv) => pv + cv, 0);
    const data = new Uint8Array(byteLength);
    blockResultList.reduce((pv, res) => {
      const buffer = res.value ?? new ArrayBuffer(0);
      data.set(new Uint8Array(buffer), pv);
      return pv + (res.value?.byteLength ?? 0);
    }, 0);
    console.log(`[${userID}] download size: `, data.byteLength);
    return response200(data.buffer);
  }

  return response404();
};

// Learn more at https://docs.deno.com/runtime/manual/examples/module_metadata#concepts
if (import.meta.main) {
  Deno.serve({
    hostname: "0.0.0.0",
    handler,
  });
}