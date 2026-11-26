export default function config(_request, response) {
  // The Maps JavaScript key is public and restricted by Kakao's web domain settings.
  response.setHeader('Cache-Control', 'no-store');
  response.json({ kakaoKey: process.env.KAKAO_JS_KEY || '' });
}
