const urls = [
  "https://raw.githubusercontent.com/googlefonts/roboto/main/src/hinted/Roboto-Regular.ttf",
  "https://raw.githubusercontent.com/googlefonts/roboto/main/src/hinted/Roboto-Bold.ttf",
  "https://raw.githubusercontent.com/googlefonts/roboto/main/src/hinted/Roboto-Italic.ttf",
  "https://cdn.jsdelivr.net/gh/googlefonts/roboto@main/src/hinted/Roboto-Regular.ttf",
  "https://cdn.jsdelivr.net/gh/googlefonts/roboto@main/src/hinted/Roboto-Bold.ttf"
];

async function test() {
  for (const url of urls) {
    try {
      console.log('Fetching:', url);
      const res = await fetch(url);
      console.log('Status:', res.status, 'Length:', res.headers.get('content-length'));
    } catch (err) {
      console.error('Error fetching:', url, err.message);
    }
  }
}

test();
