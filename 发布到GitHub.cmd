@echo off
chcp 65001 >nul
setlocal
cd /d "D:\CodeFiles\projects\dsh-reader-disguise"

echo ============================================================
echo   把 dsh-reader-disguise 推到 GitHub（yuuuuu778）
echo ============================================================
echo.
echo 【推送前请确认】已经在 GitHub 网页上建好了空仓库：
echo     https://github.com/new
echo     仓库名： dsh-reader-disguise
echo     公开(Public)，不要勾选 README / .gitignore / license
echo.
echo 这个脚本会弹出浏览器让你登录 GitHub（或输入 Personal Access Token）。
echo 登录一次以后本机就会记住，不用再来一遍。
echo.
pause

echo.
echo [1/3] 推送代码...
git push -u origin main
if errorlevel 1 (
  echo.
  echo 推送失败。常见原因：
  echo   1) 仓库还没建 —— 先去 https://github.com/new 建一个同名的空仓库
  echo   2) 登录没完成 —— 重跑本脚本，在弹窗里完成浏览器登录
  echo   3) 仓库名或用户名填错
  echo.
  pause
  exit /b 1
)

echo.
echo [2/3] 打标签 v0.2.0 并推送...
git tag -f v0.2.0
git push -f origin v0.2.0

echo.
echo [3/3] 完成。可以验证的地址：
echo     仓库   https://github.com/yuuuuu778/dsh-reader-disguise
echo     索引   https://cdn.jsdelivr.net/gh/yuuuuu778/dsh-reader-disguise@main/publish/index.json
echo.
echo 把上面「索引」那条地址填到 DSH 的
echo     插件 -> 发现 -> 管理索引源…
echo 就能在市场里搜到「阅读伪装」。
echo.
pause
