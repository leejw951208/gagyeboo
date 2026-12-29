"""설치용 ZIP을 만든다: python3 install/pack.py <출력 폴더>. 배포 워크플로가 부른다.

zip 명령 대신 쓰는 이유: 한글 파일 이름에 UTF-8 표시를 남겨 Windows에서도 깨지지 않고, Mac 실행 권한도 남는다.
"""

import sys
import zipfile
from pathlib import Path

here = Path(__file__).parent
out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)

for system in ("mac", "windows"):
    with zipfile.ZipFile(out / f"gagyeboo-{system}.zip", "w", zipfile.ZIP_DEFLATED) as z:
        for file in [here / "docker-compose.yml", *sorted((here / system).iterdir())]:
            if not file.name.startswith("."):
                z.write(file, f"가계부/{file.name}")
