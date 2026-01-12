const INDEX_HTML = `
<!DOCTYPE html>
<html>
    <head>
        <meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
        <title>Multi-User Private Cloud</title>
    </head>
    <body>
        <h2>Azusa Player Mobile - Multi-User Private Cloud on Cloudflare</h2>
        <h3>管理员设置</h3>
        <p>请在 Cloudflare Worker 的设置页面 (Settings -> Variables) 中，添加以下环境变量和KV命名空间绑定:</p>
        <ul>
            <li><b>环境变量 (Environment Variable)</b>:
                <ul>
                    <li>Variable name: <code>APM_CLOUD_ALLOWED_USERS</code></li>
                    <li>Value: 一个用逗号分隔的用户名列表 (例如: <code>userA,userB,my-device</code>)</li>
                </ul>
            </li>
            <li><b>KV 命名空间绑定 (KV Namespace Binding)</b>:
                <ul>
                    <li>Variable name: <code>APM_KV</code></li>
                    <li>KV namespace: 选择你创建的KV命名空间</li>
                </ul>
            </li>
        </ul>
        <h3>普通用户设置</h3>
        <p>请在APP的私有云设置中，将服务器地址设置为以下格式 (末尾必须有斜杠):</p>
        <p><pre><code>https://<你的Worker域名>/<你的用户名>/</code></pre></p>
        <p>其中 <b><你的用户名></b> 必须是管理员在环境变量中设置的用户名之一。</p>
    </body>
</html>
`;

const BLOCK_SIZE = 64000; // Deno KV limit is 64k, CF is larger but we keep it for now
const DB_KEY_PREFIX = "user_backup";

// Helper functions for responses
const response200 = (data = "Ok") => new Response(data, { status: 200 });
const response200HTML = (data) => new Response(data, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
const response404 = () => new Response("Not Found or User Not Allowed", { status: 404 });

export default {
  async fetch(request, env, ctx) {
    // 1. Load user whitelist from environment variables
    const allowedUsersSrc = env.APM_CLOUD_ALLOWED_USERS || "";
    const allowedUsers = new Set(allowedUsersSrc.split(',').filter(u => u));

    const url = new URL(request.url);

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

    // Check if KV binding exists
    if (!env.APM_KV) {
      return new Response("KV Namespace 'APM_KV' is not bound.", { status: 500 });
    }

    // 4. Route to upload/download logic
    if (reqPath.toLowerCase() === "/upload" && request.method === "POST") {
      // Gzip decompression & get data
      let data;
      if (request.headers.get("content-encoding") === "gzip") {
        if (!request.body) {
          data = new ArrayBuffer(0);
        } else {
          const decompressionStream = new DecompressionStream("gzip");
          const decompressedStream = request.body.pipeThrough(decompressionStream);
          data = await new Response(decompressedStream).arrayBuffer();
        }
      } else {
        data = await request.arrayBuffer();
      }
      console.log(`[${userID}] upload size: `, data.byteLength);

      // Save data to KV
      const userDbKeyPrefix = `${DB_KEY_PREFIX}:${userID}`;

      // List and delete old keys
      const list = await env.APM_KV.list({ prefix: userDbKeyPrefix });
      const keysToDelete = list.keys.map(key => key.name);
      if (keysToDelete.length > 0) {
        // Cloudflare KV bulk delete takes an array of strings
        await env.APM_KV.delete(keysToDelete);
      }

      // Save new one, split by block size
      let pos = 0;
      let index = 0;
      const putPromises = [];
      while (pos < data.byteLength) {
        const endPos = Math.min(data.byteLength, pos + BLOCK_SIZE);
        const partData = data.slice(pos, endPos);
        putPromises.push(env.APM_KV.put(`${userDbKeyPrefix}:${index}`, partData));
        pos = endPos;
        index += 1;
      }
      putPromises.push(env.APM_KV.put(`${userDbKeyPrefix}:size`, index.toString()));
      await Promise.all(putPromises);
      return response200();

    } else if (reqPath.toLowerCase().startsWith("/download") && request.method === "GET") {
      const userDbKeyPrefix = `${DB_KEY_PREFIX}:${userID}`;

      // read kv size
      const sizeStr = await env.APM_KV.get(`${userDbKeyPrefix}:size`);
      if (sizeStr === null) {
        return response404(); // not found
      }
      const size = parseInt(sizeStr, 10);

      // read data block by block
      const getPromises = [];
      for (let i = 0; i < size; i++) {
        getPromises.push(env.APM_KV.get(`${userDbKeyPrefix}:${i}`, { type: 'arrayBuffer' }));
      }
      const blockResultList = (await Promise.all(getPromises)).filter(res => res !== null);

      // make one big data
      const byteLength = blockResultList.reduce((pv, cv) => pv + (cv?.byteLength ?? 0), 0);
      const finalBuffer = new Uint8Array(byteLength);
      let offset = 0;
      for (const buffer of blockResultList) {
        finalBuffer.set(new Uint8Array(buffer), offset);
        offset += buffer.byteLength;
      }

      console.log(`[${userID}] download size: `, finalBuffer.byteLength);
      return response200(finalBuffer.buffer);
    }

    return response404();
  },
};