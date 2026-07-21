/**
 * 얼굴 사진 → 스타일화(일러스트/3D) 아바타 생성 테스트 스크립트
 *
 * Replicate의 fofr/face-to-many 모델 사용
 * (InstantID 기반: 얼굴 정체성을 유지하면서 3D/애니메이션/픽셀아트 등으로 스타일 변환)
 *
 * 사용법:
 *   1. npm install
 *   2. .env.example을 .env로 복사하고 REPLICATE_API_TOKEN 입력
 *      (https://replicate.com/account/api-tokens 에서 발급)
 *   3. node test-avatar.js ./samples/face.jpg 3d
 *
 * ⚠️ 주의: Replicate 모델의 정확한 input 파라미터명은 시간이 지나며 바뀔 수 있습니다.
 *    막히면 https://replicate.com/fofr/face-to-many/api 에서 최신 스키마를 확인하고
 *    아래 buildInput() 함수만 맞춰 수정하면 됩니다.
 */

import fs from "fs";
import path from "path";
import dotenv from "dotenv";
dotenv.config();

const API_TOKEN = process.env.REPLICATE_API_TOKEN;
const MODEL = "fofr/face-to-many";

if (!API_TOKEN) {
  console.error("❌ .env 파일에 REPLICATE_API_TOKEN을 설정해주세요.");
  process.exit(1);
}

function imageToDataUri(filePath) {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const mime = ext === "jpg" ? "jpeg" : ext;
  const data = fs.readFileSync(filePath).toString("base64");
  return `data:image/${mime};base64,${data}`;
}

// style: "3D" | "Emoji" | "Video game" | "Pixels" | "Clay" | "Toy" 등
function buildInput(facePath, style) {
  return {
    image: imageToDataUri(facePath),
    style: style || "3D",
    prompt: "portrait, plain background, looking at camera",
    negative_prompt: "blurry, low quality, distorted face",
    instant_id_strength: 0.8, // 얼굴 정체성 유지 강도 (0~1, 높을수록 원본 얼굴에 가까움)
    prompt_strength: 4.5,
  };
}

async function submit(facePath, style) {
  const res = await fetch(`https://api.replicate.com/v1/models/${MODEL}/predictions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${API_TOKEN}`,
      Prefer: "wait", // 짧은 작업은 동기적으로 기다려줌 (최대 60초)
    },
    body: JSON.stringify({ input: buildInput(facePath, style) }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(`제출 실패 (${res.status}): ${JSON.stringify(data)}`);
  }
  return data;
}

async function pollIfNeeded(prediction) {
  if (prediction.status === "succeeded") return prediction.output;

  let current = prediction;
  const start = Date.now();
  while (Date.now() - start < 120000) {
    if (current.status === "succeeded") return current.output;
    if (current.status === "failed" || current.status === "canceled") {
      throw new Error(`생성 실패: ${JSON.stringify(current.error)}`);
    }
    console.log(`   ⏳ 처리중... (status: ${current.status})`);
    await new Promise((r) => setTimeout(r, 2000));
    const res = await fetch(current.urls.get, {
      headers: { Authorization: `Bearer ${API_TOKEN}` },
    });
    current = await res.json();
  }
  throw new Error("제한 시간 초과");
}

async function downloadImage(url, outPath) {
  const res = await fetch(url);
  const buffer = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, buffer);
}

async function main() {
  const [facePath, style] = process.argv.slice(2);

  if (!facePath) {
    console.log("사용법: node test-avatar.js <얼굴사진경로> [스타일: 3D|Emoji|Video game|Pixels|Clay|Toy]");
    process.exit(1);
  }

  console.log(`1️⃣  아바타 생성 요청 제출중... (스타일: ${style || "3D"})`);
  const prediction = await submit(facePath, style);
  console.log(`   ✅ 제출 완료 (id: ${prediction.id}, status: ${prediction.status})`);

  console.log("2️⃣  결과 대기중...");
  const output = await pollIfNeeded(prediction);
  const outputs = Array.isArray(output) ? output : [output];
  console.log(`   ✅ 생성 완료! ${outputs.length}개 이미지 생성됨`);

  console.log("3️⃣  결과 저장중...");
  for (let i = 0; i < outputs.length; i++) {
    const outPath = `./results/avatar_${Date.now()}_${i}.png`;
    await downloadImage(outputs[i], outPath);
    console.log(`   💾 저장됨: ${outPath}`);
  }

  console.log("\n🎉 테스트 완료! ./results 폴더를 확인해보세요.");
  console.log("   체크포인트: 원본 얼굴과 닮았는가? 스타일이 자연스러운가?");
}

main().catch((err) => {
  console.error("❌ 오류 발생:", err.message);
  process.exit(1);
});
