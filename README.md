# LAN Share - 局域网文件共享平台

## 项目概述

一个基于 Flask 的局域网文件共享交互网站，支持多角色显示（Cookie 区分身份），
支持文件、图片、视频、文字分享，支持备注描述和评论互动。

- **访问地址**: `http://192.168.77.33:8080`（本机 `http://127.0.0.1:8080`）
- **统一账号**: `admin` / `share123`
- **角色区分**: 首次登录设置显示名称，通过设备 MAC 地址自动绑定；后续访问自动识别，无需重复输入

## 功能列表

| 功能 | 说明 |
|------|------|
| 文件上传 | 图片、视频、音频、文档、压缩包、代码等，单文件最大 500MB |
| 文字分享 | 标题 + 正文，URL 自动识别为链接 |
| 分类浏览 | 全部 / 图片 / 视频 / 音频 / 文档 / 文字 |
| 搜索 | 按文件名、描述、上传者搜索 |
| 备注描述 | 每个文件和文字都可添加/编辑备注说明 |
| 评论 | 对任意内容添加评论讨论 |
| 身份切换 | 点击导航栏身份徽章随时切换显示名称 |
| 图片缩略图 | 上传图片自动生成缩略图 |
| 复制链接 | 可复制分享链接发送给局域网内其他人 |

## 技术栈

| 层 | 技术 |
|----|------|
| 后端 | Python 3.12 + Flask 3.1 |
| 数据库 | SQLite（自动创建于 `data/share.db`） |
| 前端 | 原生 HTML/CSS/JS，无框架 |
| 缩略图 | Pillow |
| 进程 | pythonw.exe（无窗口运行） |

## 项目结构

```
C:\Users\Administrator\lan-share\
├── app.py                    # Flask 应用主文件（路由、API、数据库）
├── requirements.txt          # Python 依赖
├── start-server.vbs          # 静默启动脚本（无命令行窗口）
├── stop-server.bat           # 停止后台服务
├── setup-autostart.ps1       # 开机自启安装脚本（PowerShell）
├── static/
│   ├── css/style.css         # 全局样式（响应式布局）
│   └── js/main.js            # 前端逻辑（上传、加载、评论、模态框）
├── templates/
│   ├── login.html            # 登录页面
│   └── index.html            # 主界面（导航栏、侧边栏、内容区）
├── uploads/                  # 上传文件存储目录
│   └── .thumbnails/          # 图片缩略图缓存
└── data/
    └── share.db              # SQLite 数据库（自动创建）
```

## 数据库表结构

### files（文件表）
| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER PK | 自增主键 |
| uuid | TEXT UNIQUE | 12位唯一标识 |
| filename | TEXT | 存储文件名（uuid_原始名） |
| original_name | TEXT | 原始文件名 |
| file_size | INTEGER | 文件大小（字节） |
| file_type | TEXT | 类别：image/video/audio/pdf/text/archive/office/other |
| mime_type | TEXT | MIME 类型 |
| description | TEXT | 备注描述 |
| uploader_name | TEXT | 上传者显示名称 |
| created_at | TEXT | 上传时间 |

### text_posts（文字帖表）
| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER PK | 自增主键 |
| uuid | TEXT UNIQUE | 12位唯一标识 |
| title | TEXT | 标题 |
| content | TEXT | 正文内容 |
| description | TEXT | 备注描述 |
| author_name | TEXT | 作者显示名称 |
| created_at | TEXT | 发布时间 |

### comments（评论表）
| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER PK | 自增主键 |
| target_type | TEXT | 目标类型：file / text |
| target_uuid | TEXT | 目标 UUID |
| author_name | TEXT | 评论者显示名称 |
| content | TEXT | 评论内容 |
| created_at | TEXT | 评论时间 |

### device_bindings（设备绑定表）
| 字段 | 类型 | 说明 |
|------|------|------|
| mac_address | TEXT PK | 设备 MAC 地址（唯一） |
| display_name | TEXT | 绑定的显示名称 |
| created_at | TEXT | 首次绑定时间 |
| updated_at | TEXT | 最后更新时间 |

## API 接口

### 认证
| 路由 | 方法 | 说明 |
|------|------|------|
| `/login` | GET | 检测设备 MAC，已绑定则自动登录跳转；未绑定显示登录页 |
| `/login` | POST | 登录并绑定设备，表单：username, password, display_name |
| `/logout` | GET | 退出登录，清除 session 和 cookie |
| `/set-identity` | POST | 切换身份并更新 MAC 绑定，JSON：`{"name": "新名称"}` |

### 内容
| 路由 | 方法 | 说明 |
|------|------|------|
| `/` | GET | 主页面（需登录） |
| `/api/items` | GET | 混合列表（文件+文字），参数：`page`, `search` |
| `/api/files` | GET | 文件列表，参数：`type`, `page`, `search` |
| `/api/texts` | GET | 文字列表，参数：`page`, `search` |
| `/api/item/<type>/<uuid>` | GET | 详情（含评论），type 为 `file` 或 `text` |
| `/api/upload` | POST | 上传文件/发布文字，multipart/form-data |
| `/api/comment` | POST | 添加评论，JSON：`{"target_type":"", "target_uuid":"", "content":""}` |
| `/api/update-description` | POST | 更新备注，JSON：`{"item_type":"", "item_uuid":"", "description":""}` |
| `/api/delete` | POST | 删除内容，JSON：`{"item_type":"", "item_uuid":""}` |

### 文件服务
| 路由 | 方法 | 说明 |
|------|------|------|
| `/uploads/<filename>` | GET | 下载/查看上传文件（需登录） |
| `/thumbnails/<filename>` | GET | 查看缩略图（需登录） |

## 多角色机制（MAC 地址自动识别）

单一共享账号登录，通过设备 MAC 地址自动区分身份：

1. **首次登录**：输入用户名、密码和显示名称（如"张三"、"会议室电脑"、"投影屏"）
2. **MAC 绑定**：服务端通过 ARP 表获取设备 MAC 地址，与显示名称绑定存入数据库
3. **自动识别**：已绑定设备再次访问时，自动识别 MAC 直接登录，无需填写任何表单
4. **Cookie 辅助**：显示名称同时存入 Cookie（365 天有效），作为快速读取缓存
5. **切换身份**：点击导航栏右侧的身份徽章，可随时更换显示名称（同步更新 MAC 绑定）
6. **本机降级**：127.0.0.1 访问时无法获取 MAC，降级为纯 Cookie 模式

每台设备首次登录时设置不同的显示名称，之后即可自动识别，实现真正的设备级溯源。

## 管理命令

```bat
:: 手动启动（静默，无窗口）
wscript "C:\Users\Administrator\lan-share\start-server.vbs"

:: 停止服务
"C:\Users\Administrator\lan-share\stop-server.bat"

:: 查看开机自启任务
schtasks /query /tn "LAN Share Server"

:: 删除开机自启
schtasks /delete /tn "LAN Share Server" /f
```

## 开机自启

Windows 计划任务 "LAN Share Server"，用户登录后 30 秒自动静默启动。
重新配置：以管理员身份运行 PowerShell 执行 `setup-autostart.ps1`。

## 允许的文件类型

**图片**: jpg, jpeg, png, gif, bmp, webp, svg
**视频**: mp4, webm, avi, mov, mkv, flv, wmv
**音频**: mp3, wav, ogg, flac, aac, m4a
**文档**: pdf, doc, docx, xls, xlsx, ppt, pptx
**文本**: txt, md, csv, json, xml, html, css, js, py, java, cpp, c, h, go, rs, ts, vue, ini, cfg, yaml, yml, toml
**压缩包**: zip, rar, 7z, tar, gz, bz2
**其他**: psd, ai, epub, mobi

## 文件大小限制

单文件最大 **500MB**（可在 `app.py:46` 修改 `MAX_FILE_SIZE`）。
