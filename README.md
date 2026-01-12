# Azusa Player Mobile 私有云后端部署指南

本文档提供了为 [Azusa Player Mobile APP](https://github.com/lovegaoshi/azusa-player-mobile) 部署私有云备份后端的两种方案：**Deno Deploy** 和 **Cloudflare Workers**。两种方案都实现了基于白名单的安全多用户模型。请根据您的偏好选择其中一种进行部署。

## 核心功能

*   **多用户支持**：通过在 URL 路径中指定用户名，服务可以为多个用户独立存储和恢复备份数据。
*   **白名单安全机制**：通过设置环境变量，您可以精确控制哪些用户有权使用此服务，有效防止未经授权的访问。
*   **兼容 APP**：无需登录 Bilibili 账号，也无需重新编译 APP。

## 方案一：使用 Deno Deploy 部署

Deno Deploy 是一个简单快捷的 JavaScript/TypeScript Serverless 平台。

### 步骤 1：准备代码

*   将 `deno-main.ts` 文件中的全部代码复制到剪贴板。

### 步骤 2：在 Deno Deploy 中创建项目

1.  登录 [Deno Deploy](https://dash.deno.com/)。
2.  点击 "New Project"，然后选择 "Playground"。
3.  删除默认代码，将 `deno-main.ts` 的代码粘贴进去。

### 步骤 3：设置环境变量（用户白名单）

1.  在项目页面，点击 **Settings** -> **Environment Variables**。
2.  添加一个环境变量：
    *   **Key**: `APM_CLOUD_ALLOWED_USERS`
    *   **Value**: 输入您的用户白名单，用逗号分隔（例如 `userA,userB,my-device`）。
3.  点击 **Save**。

### 步骤 4：部署与使用

1.  点击页面顶部的 **Save and Deploy**。
2.  部署成功后，您会得到一个 `.deno.dev` 的域名。
3.  在 APP 中，用户需要将“服务器地址”设置为 `https://<你的Deno域名>/<你的用户名>/`（**末尾必须有斜杠**）。

---

## 方案二：使用 Cloudflare Workers 部署

Cloudflare Workers 是一个功能强大、性能卓越的全球性 Serverless 平台。

### 步骤 1：创建 Worker

1.  登录 [Cloudflare](https://dash.cloudflare.com/)，在左侧菜单中选择 **Workers & Pages**。
2.  点击 **Create application** -> **Create Worker**。
3.  为您的 Worker 命名（例如 `apm-private-cloud`）并点击 **Deploy**。

### 步骤 2：粘贴并部署代码

1.  点击 **Edit code**。
2.  删除默认代码，将 `cloudflare-worker.js` 文件中的**全部内容**粘贴进去。
3.  点击 **Save and deploy**。

### 步骤 3：创建并绑定 KV 存储

1.  返回 **Workers & Pages** 概览，进入 **KV** 标签页。
2.  点击 **Create a namespace**，输入名称 `APM_KV` 并创建。
3.  回到您的 Worker 的 **Settings** -> **Variables** 页面。
4.  在 **KV Namespace Bindings** 部分，点击 **Add binding**。
    *   **Variable name**: `APM_KV`
    *   **KV namespace**: 选择您刚刚创建的 `APM_KV`。
5.  点击 **Save**。

### 步骤 4：设置环境变量（用户白名单）

1.  在同一页面的 **Environment Variables** 部分，点击 **Add variable**。
    *   **Variable name**: `APM_CLOUD_ALLOWED_USERS`
    *   **Value**: 输入您的用户白名单，用逗号分隔（例如 `userA,userB,my-device`）。
2.  点击 **Save**。

### 步骤 5：使用

1.  您的 Worker 现已完全配置。
2.  在 APP 中，用户需要将“服务器地址”设置为 `https://<你的Worker域名>/<你的用户名>/`（**末尾必须有斜杠**）。