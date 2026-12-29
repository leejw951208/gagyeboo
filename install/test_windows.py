"""Windows 실행 도구 시험. Windows에서만 돈다: python install/test_windows.py

도커 자리에 흉내 내는 docker.exe를 넣고 가계부.bat을 실제로 눌러 본다.
진짜 도커 실행, 더블클릭, 보안 경고, 휴대폰 접속은 확인하지 못한다.
"""

import os
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

here = Path(__file__).parent
root = Path(tempfile.mkdtemp())
state = root / "state"
fake = root / "fake"
home = root / "홍 길동"
app = root / "내려 받기" / "가계부"
for folder in (state, fake, home, app.parent):
    folder.mkdir(parents=True)

FAKE_DOCKER = r"""
using System; using System.IO;
class P {
  static string S(string n) { return Path.Combine(Environment.GetEnvironmentVariable("FAKE_STATE"), n); }
  static int Main(string[] a) {
    File.AppendAllText(S("log"), string.Join("|", a) + "\n");
    if (a[0] == "info") {
      if (!File.Exists(S("off"))) return 0;
      int left = int.Parse(File.ReadAllText(S("off")));
      if (left <= 1) File.Delete(S("off")); else File.WriteAllText(S("off"), (left - 1).ToString());
      return 1;
    }
    switch (a[1]) {
      case "up":
        if (a[a.Length - 1] != "db") File.WriteAllText(S("running"), "");
        Console.Error.WriteLine("Container started");
        return 0;
      case "stop": File.Delete(S("running")); return 0;
      case "port":
        if (!File.Exists(S("running"))) { Console.Error.WriteLine("no container"); return 1; }
        Console.WriteLine("0.0.0.0:" + Environment.GetEnvironmentVariable("FAKE_PORT"));
        return 0;
      case "pull": return File.Exists(S("pullfail")) ? 1 : 0;
      case "cp":
        if (a[2].StartsWith("db:")) File.Copy(S("dump"), a[3], true); else File.Copy(a[2], S("upload"), true);
        return 0;
      case "exec":
        if (a[4] == "pg_dump") File.WriteAllText(S("dump"), "PGDMP" + File.ReadAllText(S("db")));
        if (a[4] == "pg_restore") {
          string s = File.ReadAllText(S("upload"));
          if (!s.StartsWith("PGDMP")) { Console.Error.WriteLine("not a valid archive"); return 1; }
          File.WriteAllText(S("restored"), s.Substring(5));
        }
        if (string.Join(" ", a).Contains("alter database gagyeboo_restore rename to gagyeboo")) File.Copy(S("restored"), S("db"), true);
        return 0;
    }
    return 9;
  }
}
"""


class Health(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200 if self.path == "/api/health" else 404)
        self.end_headers()

    def log_message(self, *args):
        pass


server = HTTPServer(("0.0.0.0", 0), Health)
threading.Thread(target=server.serve_forever, daemon=True).start()
port = server.server_port

(fake / "docker.cs").write_text(FAKE_DOCKER, encoding="utf-8")
windir = Path(os.environ["SystemRoot"])
csc = windir / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
subprocess.run([str(csc), "/nologo", f"/out:{fake / 'docker.exe'}", str(fake / "docker.cs")], check=True)

# 탐색기의 [압축 풀기]와 같은 기능으로 푼다
subprocess.run([sys.executable, str(here / "pack.py"), str(root)], check=True)
unzip = (
    "$s = New-Object -ComObject Shell.Application;"
    f"$s.NameSpace('{app.parent}').CopyHere($s.NameSpace('{root / 'gagyeboo-windows.zip'}').Items(), 20)"
)
subprocess.run(["powershell", "-NoProfile", "-Command", unzip], check=True, timeout=120)
for _ in range(30):
    if len(list(app.glob("*"))) == 3:
        break
    time.sleep(1)
print("압축을 푼 파일:", sorted(p.name for p in app.glob("*")))

system_path = f"{windir}\\System32;{windir};{windir}\\System32\\WindowsPowerShell\\v1.0"


def run(keys, folder=app, path=f"{fake};{system_path}"):
    """한국어 Windows처럼 코드 페이지 949인 창에서 가계부.bat을 열고 keys를 누른다"""
    env = {**os.environ, "PATH": path, "USERPROFILE": str(home), "FAKE_STATE": str(state), "FAKE_PORT": str(port)}
    done = subprocess.run(
        ["cmd", "/c", "chcp 949 >nul & 가계부.bat"],
        cwd=folder, env=env, input=keys.encode(), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=240,
    )
    text = done.stdout.decode("utf-8", errors="replace")
    print(f"\n===== 입력 {keys!r}\n{text}")
    return text


failed = []


def check(name, ok):
    print(("통과: " if ok else "실패: ") + name)
    if not ok:
        failed.append(name)


backup_dir = home / "가계부 백업"
backups = lambda: sorted(backup_dir.glob("*.dump"))
db = lambda: (state / "db").read_text()
(state / "db").write_text("before")

check("한글 파일 이름이 깨지지 않는다", (app / "가계부.bat").exists())

out = run("6\r\n")
check("메뉴가 한글로 나온다", "3) 새 버전으로 바꾸기" in out)
check("꺼져 있으면 켜라고 안내한다", "가계부가 꺼져 있어요" in out)
check("문법·실행 오류가 없다", "FullyQualifiedErrorId" not in out)

out = run("\r\n")
check("엔터로 켜진다", "가계부가 켜졌어요" in out and f"http://localhost:{port}" in out)
check("휴대폰 주소가 나온다", f":{port}  (같은 와이파이에서만" in out)

out = run("4\r\n")
check("백업 파일이 생긴다", "백업했어요" in out and [b.read_text() for b in backups()] == ["PGDMPbefore"])

(state / "db").write_text("after")
time.sleep(1.1)
out = run("5\r\n1\r\nn\r\n")
check("되돌리기를 취소할 수 있다", "취소했어요" in out and db() == "after" and len(backups()) == 1)

out = run("5\r\n1\r\ny\r\n")
check("백업으로 되돌린다", "백업한 기록으로 되돌렸어요" in out and db() == "before")
check("되돌리기 전 기록도 백업한다", [b.read_text() for b in backups()] == ["PGDMPbefore", "PGDMPafter"])

(backup_dir / "가계부-0000.dump").write_text("broken")
time.sleep(1.1)
out = run("5\r\n1\r\ny\r\n")
check("깨진 백업이면 기록을 그대로 둔다", "읽지 못했어요" in out and db() == "before")
out = run("5\r\n99\r\n")
check("없는 번호면 취소한다", "취소했어요" in out)

time.sleep(1.1)
count = len(backups())
out = run("3\r\n")
check("새 버전을 받기 전에 백업한다", "가계부가 켜졌어요" in out and len(backups()) == count + 1)
(state / "pullfail").touch()
out = run("3\r\n")
check("새 버전을 못 받으면 알린다", "새 버전을 받지 못했어요" in out)

out = run("2\r\n")
check("꺼진다", "가계부를 껐어요" in out and not (state / "running").exists())

(state / "off").write_text("2")
out = run("1\r\n")
check("Docker가 켜질 때까지 기다린다", "Docker를 켜는 중이에요" in out and "가계부가 켜졌어요" in out)

out = run("1\r\n", path=system_path)
check("Docker가 없으면 설치를 안내한다", "설치되어 있지 않아요" in out)
out = run("9\r\n")
check("잘못된 메뉴 번호를 알린다", "1부터 6 사이" in out)

alone = root / "zip 안"
alone.mkdir()
(alone / "가계부.bat").write_bytes((app / "가계부.bat").read_bytes())
out = run("\r\n", folder=alone)
check("압축을 안 풀었으면 풀라고 안내한다", "압축을 먼저 풀어 주세요" in out)

print("\n도커 호출:\n" + (state / "log").read_text(encoding="utf-8"))
if failed:
    sys.exit("실패: " + ", ".join(failed))
print("모두 통과")
