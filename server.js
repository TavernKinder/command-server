const net = require("net");
const fs = require("fs");
const path = require("path");
require("dotenv").config();

const port = process.env.PORT || 5000;
const secretKey = process.env.SUPERSECRETKEY || "default_secret_key";
process.stdin.setEncoding("utf8");

function logMessage(message, from) {
  const logFilePath = path.join(__dirname, "chat.log");
  const timestamp = new Date().toISOString();
  const logEntry = `[${timestamp}] ${from || "Unknown"}: ${message}\n`;
  fs.appendFile(logFilePath, logEntry, (err) => {
    if (err) {
      console.error(`Error writing to log file: ${err}`);
    }
  });
}

// Standard class to call client from the server and store client information such as id and name
let Chatter = class {
  constructor(socket) {
    this.socket = socket;
    this.id = `${socket.remoteAddress}:${socket.remotePort}`;
    this.name = null;
  }
  setName(name) {
    this.name = name;
  }
};

let clientList = [];

function acceptServerCommand(command) {
  logMessage(`Command received: /${command}`, "System");
  let providedKey = undefined;
  switch (command) {
    case "":
      throw new Error("Command cannot be empty");
      break;
    case "help":
      console.log(
        "Available commands:\n" +
          "/help - Show this help message\n" +
          "/clientlist - List all chatters in the chat room\n" +
          "/kick <name> <secret_key> - Kick a user from the chat\n" +
          "/purge <secret_key> - Kick all users from the chat\n" +
          "/w <name> <message> - Send a private message to a user\n",
      );
      break;
    case command.match(/^purge\s+\w+$/)?.input:
      providedKey = command.split(" ")[1];
      if (providedKey !== secretKey) {
        console.log("Invalid secret key. Command rejected.");
        return;
      } else {
        clientList.forEach((client) => {
          client.socket.end();
        });
        clientList = [];
        logMessage("All users have been kicked from the chat.", "System");
        broadcastMessage("All users have been kicked from the chat.\n", null);
      }
      break;
    // KICK COMMAND FOR SERVER
    case command.match(new RegExp(`^kick\\s+\\w+\\s+${secretKey}$`))?.input: {
      let kickedName = command.split(" ")[1];
      providedKey = command.split(" ")[2];
      if (providedKey !== secretKey) {
        console.log("Invalid secret key. Command rejected.");
        return;
      } else {
        kickClientByName(kickedName, secretKey, null);
      }
      break;
    }
    // WHISPER COMMAND FOR SERVER
    case command.match(/^w\s+\w+\s+.+/)?.input:
      let parts = command.split(" ");
      let recipientName = parts[1];
      let message = parts.slice(2).join(" ");
      whisperMessage(message, { name: "Server" }, recipientName);
      break;
    case "clientlist":
      let clientNames = clientList.map((c) => c.name).join(", ");
      console.log(`Current chatters: ${clientNames}`);
      break;
    default:
      console.log(`Unknown command: /${command}`);
  }
}

function acceptClientCommand(command, client) {
  client = clientList.find((c) => c.socket === client) || {
    name: "Unknown",
    socket: { write: () => {}, end: () => {} },
  };
  logMessage(`Command received: /${command}`, client.name);
  switch (command) {
    case "":
      throw new Error("Command cannot be empty");
      break;
    case "help":
      client.socket.write(
        "Available commands:\n" +
          "/help - Show this help message\n" +
          "/clientlist - List all chatters in the chat room\n" +
          "/exit - Exit the chat\n" +
          "/username <new_name> - Change your display name\n" +
          "/kick <name> <secret_key> - Kick a user from the chat\n",
      );
      break;
    case "exit":
      client.socket.write("Goodbye!\n");
      client.socket.end();
      break;
    case "clientlist":
      let clientNames = clientList.map((c) => c.name).join(", ");
      client.socket.write(`Current chatters: ${clientNames}\n`);
      break;
    // CHANGE USERNAME COMMAND
    case command.match(/^username\s+\w+/)?.input:
      let newName = command.split(" ")[1];
      changeClientName(client, newName);
      break;
    // KICK COMMAND FOR CLIENT
    case command.match(new RegExp(`^kick\\s+\\w+\\s+${secretKey}$`))?.input:
      {
        let kickedName = command.split(" ")[1];
        let providedKey = command.split(" ")[2];
        if (providedKey !== secretKey) {
          client.socket.write("Invalid secret key. Command rejected.\n");
          return;
        } else {
          kickClientByName(kickedName, secretKey, client);
        }
        break;
      }
      break;
    default:
      client.socket.write(`Unknown command: /${command}\n`);
  }
}

function changeClientName(client, newName) {
  switch (newName) {
    case "":
      client.socket.write(
        "Name cannot be empty. Please choose a valid name.\n",
      );
      return;
    case newName.length > 20:
      client.socket.write(
        "Name too long. Please choose a name under 20 characters.\n",
      );
      return;
    case clientList.some((c) => c.name === newName):
      client.socket.write(
        "Name already taken. Please choose a different name.\n",
      );
      return;
    case client.name === newName:
      client.socket.write("You are already using this name.\n");
      return;
    default:
      let oldName = client.name;
      client.name = newName;
      logMessage(`${oldName} changed name to ${newName}`, "System");
      broadcastMessage(
        `${oldName} changed name to ${newName}\n`,
        client.socket,
      );
      return;
  }
}

function whisperMessage(message, sender, recipientName) {
  let recipient = clientList.find((c) => c.name === recipientName);
  if (recipient) {
    recipient.socket.write(`Whisper from ${sender.name}: ${message}\n`);
    sender.socket.write(`Whisper to ${recipient.name}: ${message}\n`);
    logMessage(`Whisper from ${sender.name} to ${recipient.name}: ${message}`);
  } else {
    sender.socket.write(`No client found with the name: ${recipientName}\n`);
  }
}

function kickClientByName(kickedName, secretKey, client) {
  // Find the client object by name
  const kickedClient = clientList.find((c) => c.name === kickedName);
  if (!kickedClient) {
    if (client) {
      client.socket.write(`No client found with the name: ${kickedName}\n`);
    } else {
      console.log(`No client found with the name: ${kickedName}`);
    }
    return;
  }
  // Remove the client from the list and notify
  clientList = clientList.filter((c) => c !== kickedClient);
  logMessage(`${kickedClient.name} has been kicked from the chat.`, "System");
  broadcastMessage(
    `${kickedClient.name} has been kicked from the chat.\n`,
    null,
  );
  kickedClient.socket.end();
}

function broadcastMessage(message, sender) {
  clientList.forEach((client) => {
    if (!sender || client.socket !== sender.socket) {
      client.socket.write(message);
    }
  });
}

// Initialize the server
const server = net
  .createServer((client) => {
    // Assign a unique ID to the client and send a welcome message
    let clientId = `${client.remoteAddress}:${client.remotePort}`;
    client.write(`Welcome to the chat server!\n`);
    // Check if the chat room is empty, send a list of other clients in the chat room if there are any.
    if (clientList.length > 0) {
      client.write(
        `Other Chatters in here with you: ${clientList
          .map((c) => c.name)
          .join(", ")}\n`,
      );
    } else {
      client.write(
        "You are alone in the chat. Maybe invite someone to join.\n",
      );
    }
    // Add the new client to the client list and broadcast a message to all other chatters that a new chatter has joined the chat
    clientList.push(new Chatter(client));
    clientList[clientList.length - 1].setName(`Guest${clientList.length}`);
    logMessage(
      `${clientList[clientList.length - 1].name} has joined the chat.`,
      "System",
    );
    broadcastMessage(
      `${clientList[clientList.length - 1].name} has joined the chat.\n`,
      client,
    );
  })
  .listen(port, () => {
    console.log(`Server listening on port:${port}`);
    logMessage(`Server started on port:${port}`, "System");
  });

// Handle incoming message from the client and broadcast it to all other clients
server.on("connection", (client) => {
  client.setEncoding("utf8");
  client.on("data", (data) => {
    let sender = clientList.find((c) => c.socket === client);
    if (sender) {
      let message = `${sender.name}: ${data}`;
      if (data.startsWith("/")) {
        let command = data.slice(1).trim();
        try {
          logMessage(
            `${sender.name} [${sender.id}] Command received: /${command}`,
            "System",
          );
          acceptClientCommand(command, client);
        } catch (err) {
          client.write(`Error: ${err.message}\n`);
        }
      } else {
        logMessage(data, sender.name);
        broadcastMessage(message, client);
      }
    }
  });
  client.on("close", () => {
    let sender = clientList.find((c) => c.socket === client);
    if (sender) {
      clientList = clientList.filter((c) => c.socket !== client);
      logMessage(`${sender.name} has left the chat.`, "System");
      broadcastMessage(`${sender.name} has left the chat.\n`, client);
    }
  });
});

server.on("close", () => {
  console.log("Server closed");
  logMessage("Server closed", "System");
});

server.on("error", (err) => {
  console.error(`Server error: ${err}`);
  logMessage(`Server error: ${err}`, "System");
});

process.stdin.on("data", (data) => {
  if (data.startsWith("/")) {
    let command = data.slice(1).trim();
    try {
      logMessage(`Server Command received: /${command}`, "System");
      acceptServerCommand(command, null);
    } catch (err) {
      console.error(`Error: ${err.message}`);
    }
  } else {
    logMessage(data, "System");
    broadcastMessage(`Server: ${data}`, null);
  }
});
