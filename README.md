# 온기장이 음악놀이 (@ongijang)

리듬 놀이 두 가지를 한곳에 모은 정적 웹사이트입니다. 설치 없이 브라우저에서 바로 열려요.

## 들어 있는 놀이

| 폴더 | 놀이 | 내용 |
| --- | --- | --- |
| `fruit/` | 톡톡! 과일 | C키 스윙 과일 동요 8곡 |
| `nutcracker/` | 톡톡! 호두까기 | 차이코프스키 오케스트라 명곡 8선 |

- `index.html` — 두 놀이로 가는 첫 화면(허브)
- `.nojekyll` — GitHub Pages가 파일을 그대로 제공하도록 비워 둔 표식

## 올리는 방법 (GitHub Pages)

이 폴더의 파일을 저장소 `main` 브랜치 루트에 올리고, 저장소 설정의 **Pages**에서
`Deploy from a branch → main / (root)`를 고르면 됩니다.
잠시 뒤 아래 주소에서 열려요.

- 허브: `https://<사용자>.github.io/<저장소>/`
- 톡톡! 과일: `https://<사용자>.github.io/<저장소>/fruit/`
- 톡톡! 호두까기: `https://<사용자>.github.io/<저장소>/nutcracker/`

## 참고

- 글꼴은 jsDelivr CDN의 **Pretendard**를 불러오고, 불러오지 못하면 기기 기본 고딕 글꼴로 보여요.
- 최고 점수는 방문자의 브라우저(`localStorage`)에만 저장되며 서버로 보내지 않아요.
- 각 놀이 화면 왼쪽 위의 `← 목록`을 누르면 이 허브로 돌아와요. (게임 중이거나 릴스 화면일 때는 숨겨져요.)
- 음원·이미지·게임 규칙은 원본 그대로이며, 웹 호스팅을 위해 글꼴 링크와 `← 목록` 링크만 더했습니다.

Instagram: [@ongijang](https://www.instagram.com/ongijang/)
