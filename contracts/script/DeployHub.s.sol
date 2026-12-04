// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {SteadyHub} from "../src/hub/SteadyHub.sol";

/// Deploys SteadyHub to HyperEVM testnet. Reads everything from contracts/.env.
contract DeployHub is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(pk);

        vm.startBroadcast(pk);
        SteadyHub hub = new SteadyHub(
            deployer, // owner (can only call setOperator)
            vm.envAddress("OPERATOR"),
            vm.envAddress("USDC"),
            vm.envAddress("CORE_DEPOSIT_WALLET"),
            vm.envAddress("TRADING_ACCOUNT"),
            type(uint32).max, // coreDex: spot (perps destination failed on testnet)
            vm.envAddress("TREASURY"),
            100 // early-exit fee: 1%
        );
        vm.stopBroadcast();

        console.log("SteadyHub deployed at:", address(hub));
        console.log("owner:", deployer);
    }
}