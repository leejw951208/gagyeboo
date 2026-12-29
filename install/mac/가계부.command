#!/bin/bash
# 가계부 실행 도구(Mac). 더블클릭하면 메뉴가 뜬다. 바꾸면 install/windows/gagyeboo.ps1도 같이 고친다
cd "$(dirname "$0")" || exit 1
export PATH="$PATH:/usr/local/bin:/opt/homebrew/bin:$HOME/.docker/bin:/Applications/Docker.app/Contents/Resources/bin"
# 폴더를 지우거나 새로 받아도 백업이 남도록 홈 폴더에 둔다
BACKUP_DIR="${GAGYEBOO_BACKUP_DIR:-$HOME/가계부 백업}"

in_db() { docker compose exec -T db "$@" </dev/null; }

check_docker() {
  if ! command -v docker >/dev/null 2>&1; then
    echo "Docker Desktop이 설치되어 있지 않아요."
    echo "https://www.docker.com/products/docker-desktop 에서 설치한 뒤 다시 열어 주세요."
    return 1
  fi
  docker info >/dev/null 2>&1 && return 0
  echo "Docker를 켜는 중이에요. 1~2분 걸릴 수 있어요."
  open -a Docker >/dev/null 2>&1
  for _ in $(seq 1 90); do
    docker info >/dev/null 2>&1 && return 0
    sleep 2
  done
  echo "Docker가 켜지지 않았어요. Docker Desktop을 직접 연 뒤 다시 해 주세요."
  return 1
}

show_address() {
  local port ip
  port=$(docker compose port app 3000 2>/dev/null | head -1 | sed 's/.*://')
  if [ -z "$port" ]; then
    echo "가계부가 꺼져 있어요. 1번으로 먼저 켜 주세요."
    return 1
  fi
  ip=$(ipconfig getifaddr "$(route -n get default 2>/dev/null | awk '/interface:/{print $2}')" 2>/dev/null || ipconfig getifaddr en0 2>/dev/null)
  echo
  echo "  이 컴퓨터에서:  http://localhost:$port"
  if [ -n "$ip" ]; then
    echo "  휴대폰에서:     http://$ip:$port  (같은 와이파이에서만 열려요)"
  else
    echo "  휴대폰 주소를 찾지 못했어요. 와이파이 연결을 확인하세요."
  fi
}

start() {
  echo "가계부를 켜는 중이에요. 처음에는 몇 분 걸려요."
  if ! docker compose up -d </dev/null; then
    echo "가계부를 켜지 못했어요. 인터넷 연결을 확인하고, 'port is already allocated'라고 나오면 8080 포트를 쓰는 다른 프로그램을 꺼 주세요."
    return 1
  fi
  local port
  port=$(docker compose port app 3000 | head -1 | sed 's/.*://')
  for _ in $(seq 1 60); do
    if curl -fs -o /dev/null "http://localhost:$port/api/health"; then
      echo "가계부가 켜졌어요. 이 창은 닫아도 돼요."
      show_address
      [ -z "$GAGYEBOO_NO_OPEN" ] && open "http://localhost:$port"
      return 0
    fi
    sleep 2
  done
  echo "가계부가 응답하지 않아요. 잠시 뒤 다시 해 주세요."
  return 1
}

stop() { docker compose stop </dev/null && echo "가계부를 껐어요. 기록은 그대로 있어요."; }

# 만든 파일 경로를 BACKUP_FILE에 담는다
backup() {
  docker compose up -d --wait db </dev/null || return 1
  mkdir -p "$BACKUP_DIR" || return 1
  BACKUP_FILE="$BACKUP_DIR/가계부-$(date +%Y-%m-%d-%H%M%S).dump"
  if in_db pg_dump -U gagyeboo -Fc -f /tmp/backup.dump gagyeboo &&
    docker compose cp db:/tmp/backup.dump "$BACKUP_FILE" >/dev/null 2>&1 && [ -s "$BACKUP_FILE" ]; then
    echo "백업했어요: $BACKUP_FILE"
    return 0
  fi
  echo "백업하지 못했어요."
  return 1
}

update() {
  echo "먼저 지금 기록을 백업해요."
  backup || return 1
  if ! docker compose pull </dev/null; then
    echo "새 버전을 받지 못했어요. 인터넷 연결을 확인하세요. 기록은 그대로 있어요."
    return 1
  fi
  start
}

restore() {
  local files=() f i n file
  for f in "$BACKUP_DIR"/*.dump; do [ -f "$f" ] && files+=("$f"); done
  if [ ${#files[@]} -eq 0 ]; then
    echo "백업 파일이 없어요. '$BACKUP_DIR' 폴더에 백업 파일을 넣어 주세요."
    return 1
  fi
  echo "되돌릴 백업을 고르세요."
  for i in "${!files[@]}"; do echo "  $((i + 1))) $(basename "${files[$i]}")"; done
  read -r -p "번호: " n
  if ! [[ "$n" =~ ^[0-9]{1,4}$ ]] || ((10#$n < 1 || 10#$n > ${#files[@]})); then
    echo "취소했어요."
    return 1
  fi
  file="${files[$((10#$n - 1))]}"
  echo "지금 기록이 $(basename "$file")의 기록으로 바뀌어요. 지금 기록은 먼저 백업해 둬요."
  read -r -p "계속하려면 y를 입력하세요: " n
  if [[ "$n" != [yY] ]]; then
    echo "취소했어요."
    return 1
  fi
  backup || return 1
  # 다른 DB에 먼저 풀어 보고, 제대로 풀렸을 때만 지금 DB와 바꾼다
  if ! { docker compose cp "$file" db:/tmp/restore.dump >/dev/null 2>&1 &&
    in_db dropdb -U gagyeboo --if-exists --force gagyeboo_restore 2>/dev/null &&
    in_db createdb -U gagyeboo gagyeboo_restore &&
    in_db pg_restore -U gagyeboo --no-owner --exit-on-error -d gagyeboo_restore /tmp/restore.dump &&
    in_db psql -U gagyeboo -d gagyeboo_restore -qAt -c "select 1 from transactions limit 1" >/dev/null; }; then
    echo "이 백업 파일을 읽지 못했어요. 지금 기록은 그대로 있어요."
    return 1
  fi
  docker compose stop app </dev/null
  if in_db dropdb -U gagyeboo --if-exists --force gagyeboo_old 2>/dev/null &&
    in_db psql -U gagyeboo -d postgres -q -v ON_ERROR_STOP=1 --single-transaction \
      -c "alter database gagyeboo rename to gagyeboo_old" \
      -c "alter database gagyeboo_restore rename to gagyeboo"; then
    in_db dropdb -U gagyeboo --force gagyeboo_old
    echo "백업한 기록으로 되돌렸어요."
  else
    echo "되돌리지 못했어요. 지금 기록은 그대로 있어요."
  fi
  start
}

echo "가계부"
echo
echo "  1) 켜기"
echo "  2) 끄기"
echo "  3) 새 버전으로 바꾸기"
echo "  4) 백업하기"
echo "  5) 백업으로 되돌리기"
echo "  6) 휴대폰 주소 보기"
echo
read -r -p "번호를 입력하고 엔터를 누르세요 (그냥 엔터는 켜기): " choice
echo
case "$choice" in
  "" | 1) check_docker && start ;;
  2) check_docker && stop ;;
  3) check_docker && update ;;
  4) check_docker && backup && [ -z "$GAGYEBOO_NO_OPEN" ] && open "$BACKUP_DIR" ;;
  5) check_docker && restore ;;
  6) check_docker && show_address ;;
  *) echo "1부터 6 사이의 번호를 입력하세요." ;;
esac
echo
