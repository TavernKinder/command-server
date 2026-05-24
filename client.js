const net = require("net");
require("dotenv").config();

const port = process.env.PORT || 5000;

process.stdin.setEncoding("utf8");

// Create a client and connect to the server
const client = net.createConnection({ port }, () => {
  console.log(`Client connected to server on port:${port}`);
  let clientId = `${client.localAddress}:${client.localPort}`;
  console.log(`Client ID: ${clientId}`);
  console.log("Type a message to send to the server:");
});

// Set the encoding for incoming data
client.setEncoding("utf8");

// Handle incoming message from the server and print it to the console
client.on("data", (data) => {
  console.log(data);
});

// Handle Input from the user and send it to the server
process.stdin.on("data", (data) => {
  if (data.startsWith("/")) {
    let command = data.slice(1).trim();
    if (command === "exit") {
      client.end();
      process.exit();
    } else {
      client.write(`/${command}`);
    }
  } else {
    client.write(data);
  }
});

// Handle client disconnection
client.on("end", () => {
  console.log("Disconnected from server");
  process.exit();
});
