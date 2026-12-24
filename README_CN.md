# vite-plugin-clean-build

![npm](https://img.shields.io/npm/v/vite-plugin-clean-build) ![license](https://img.shields.io/npm/l/vite-plugin-clean-build)

一个在 Vite 构建完成后，按规则清理文件和目录的插件。

[English](README.md) | [中文](README_CN.md)

## 安装

要求 Vite 3 或更高版本以及 Node.js 18 或更高版本，当前兼容性测试覆盖 Vite 3 至 Vite 8，仅支持 ESM。

```bash
# npm
npm i vite-plugin-clean-build -D

# yarn
yarn add vite-plugin-clean-build -D

# pnpm
pnpm add vite-plugin-clean-build -D
```

## 使用

在 ESM 格式的 Vite 配置中添加插件，例如 `vite.config.mjs` 或 `vite.config.mts`。设置了 `"type": "module"` 的项目也可以使用 `vite.config.js`。

例如，在构建完成后删除 source map 文件：

```js
import { defineConfig } from 'vite';
import CleanBuild from 'vite-plugin-clean-build';

export default defineConfig({
  plugins: [CleanBuild({ patterns: ['**/*.map'] })],
});
```

## 配置项

| 名称 | 类型 | 默认值 | 描述 |
| --- | --- | --- | --- |
| `outputDir` | `string` | Vite `build.outDir` | 清理目录；显式相对路径以 `process.cwd()` 为基准 |
| `patterns` | `string[]` | `[]` | 要删除的文件和目录的 glob 规则，相对清理目录匹配 |
| `verbose` | `boolean` | `false` | 输出清理摘要和已删除路径；错误默认输出，设置 `silent` 后关闭 |
| `silent` | `boolean` | `false` | 关闭插件的全部日志，包括错误日志 |

默认使用 Vite 的 `build.outDir`，相对 Vite 的 `root` 解析。显式传入的相对 `outputDir` 以当前工作目录（`process.cwd()`）为基准；绝对路径直接使用。

使用自定义打包输出或多环境构建时，请通过 `outputDir` 指定需要清理的目标目录，不支持自动按环境选择目录。

例如，删除图片但保留 `logo.png`：

```js
import CleanBuild from 'vite-plugin-clean-build';

export default {
  plugins: [
    CleanBuild({
      patterns: ['images/**', '!images', '!images/logo.png'],
      verbose: true,
    }),
  ],
};
```

## 清理行为

Glob 规则使用正斜杠，包括 Windows 环境。`images/**` 也会匹配父目录，因此要保留 `images/logo.png`，还需排除 `images` 目录本身。清理包含隐藏文件，不允许删除所选目录之外的文件。

空规则不执行清理。插件并发删除匹配的路径，清理成功后从当前 bundle 中移除对应条目。清理失败时，插件记录错误并继续构建，bundle 保持不变。此时部分文件可能已被删除或仍在删除中。插件在每个输出的 `writeBundle` 中、文件写入完成后清理一次。监听构建同样生效，开发服务器中不执行清理。

Rollup 会并行执行各插件的 `writeBundle` 钩子，因此请将 CleanBuild 放在需要读取匹配文件的插件（例如上传 source map）之后，并让这些插件同步读取文件，或在 `generateBundle` 等更早的钩子中读取。清理后新生成的文件会保留。

当日志由外层插件统一管理时，可以设置 `silent: true`。该选项优先于 `verbose`，并且会隐藏清理错误。

该插件依赖 Vite 解析后的 `root`、`build.outDir` 和日志接口，因此仅用于 Vite。

## 更新日志

版本变更和迁移说明见 [CHANGELOG.md](https://github.com/oyjt/vite-plugin-clean-build/blob/main/CHANGELOG.md)。

## 问题反馈

遇到问题或有功能建议，请提交 [GitHub Issue](https://github.com/oyjt/vite-plugin-clean-build/issues)。

## 使用许可

[MIT License](https://github.com/oyjt/vite-plugin-clean-build/blob/main/LICENSE)

Copyright (c) 2023-present cnpath
